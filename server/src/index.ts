import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFile, writeFile, access } from 'fs/promises';
import { spawn as spawnChild, exec as execCb } from 'child_process';
import { promisify } from 'util';
import { runCpp } from './docker.js';

const execAsync = promisify(execCb);

const CF_API = 'https://codeforces.com/api';

interface CfResponse {
  status: string;
  comment?: string;
  result: any;
}

async function cfFetch(method: string, params: Record<string, string> = {}): Promise<any> {
  const url = new URL(`${CF_API}/${method}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString());
  const data = (await res.json()) as CfResponse;
  if (data.status !== 'OK') {
    throw new Error(data.comment || `API error: ${data.status}`);
  }
  return data.result;
}

const server = new McpServer({ name: 'codeforces-mcp', version: '1.0.0' });

// 1. getUserInfo
server.tool(
  'getUserInfo',
  'Fetch Codeforces user details by handle(s)',
  { handles: z.string().describe('Comma-separated user handles') },
  async ({ handles }) => {
    const result = await cfFetch('user.info', { handles });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// 2. getUserStatus - fetches a user's submissions
server.tool(
  'getUserStatus',
  'Fetch recent submissions for a user',
  {
    handle: z.string().describe('Codeforces username'),
    from: z.number().optional().describe('Start index (1-based)'),
    count: z.number().optional().describe('Number of submissions to fetch'),
  },
  async ({ handle, from, count }) => {
    const params: Record<string, string> = { handle };
    if (from !== undefined) params.from = String(from);
    if (count !== undefined) params.count = String(count);
    const result = await cfFetch('user.status', params);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// 3. getProblems
server.tool(
  'getProblems',
  'Fetch problems with optional filters',
  {
    tags: z.string().optional().describe('Comma-separated tags (e.g. "dp,math")'),
    minDifficulty: z.number().optional().describe('Minimum difficulty'),
    maxDifficulty: z.number().optional().describe('Maximum difficulty'),
  },
  async ({ tags, minDifficulty, maxDifficulty }) => {
    const params: Record<string, string> = {};
    if (tags) params.tags = tags;
    const result = await cfFetch('problemset.problems', params);

    // Filter by difficulty if specified
    let problems = result.problems || [];
    if (minDifficulty !== undefined) {
      problems = problems.filter((p: any) => p.rating && p.rating >= minDifficulty);
    }
    if (maxDifficulty !== undefined) {
      problems = problems.filter((p: any) => p.rating && p.rating <= maxDifficulty);
    }

    return { content: [{ type: 'text', text: JSON.stringify(problems, null, 2) }] };
  }
);

// 4. getContestList
server.tool(
  'getContestList',
  'Fetch list of contests',
  {
    gym: z.boolean().optional().describe('If true, include gym contests'),
  },
  async ({ gym }) => {
    const params: Record<string, string> = {};
    if (gym !== undefined) params.gym = String(gym);
    const result = await cfFetch('contest.list', params);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }
);

// 5. getUnsolvedProblems - returns problems a user has NOT solved (no AC submission)
server.tool(
  'getUnsolvedProblems',
  'Get problems that a user has not solved yet, with optional tag/difficulty filters',
  {
    handle: z.string().describe('Codeforces username'),
    tags: z.string().optional().describe('Comma-separated tags (e.g. "dp,math")'),
    minDifficulty: z.number().optional().describe('Minimum difficulty'),
    maxDifficulty: z.number().optional().describe('Maximum difficulty'),
  },
  async ({ handle, tags, minDifficulty, maxDifficulty }) => {
    // Fetch user's submissions and problemset in parallel
    const [submissions, problemset] = await Promise.all([
      cfFetch('user.status', { handle, from: '1', count: '10000' }),
      cfFetch('problemset.problems', tags ? { tags } : {}),
    ]);

    // Build set of solved problem IDs (contestId + index)
    const solved = new Set<string>();
    for (const sub of submissions as any[]) {
      if (sub.verdict === 'OK') {
        solved.add(`${sub.problem.contestId}-${sub.problem.index}`);
      }
    }

    // Filter problems user hasn't solved
    let unsolved = (problemset.problems || []).filter(
      (p: any) => !solved.has(`${p.contestId}-${p.index}`)
    );

    if (minDifficulty !== undefined) {
      unsolved = unsolved.filter((p: any) => p.rating && p.rating >= minDifficulty);
    }
    if (maxDifficulty !== undefined) {
      unsolved = unsolved.filter((p: any) => p.rating && p.rating <= maxDifficulty);
    }

    return { content: [{ type: 'text', text: JSON.stringify(unsolved, null, 2) }] };
  }
);

// 6. executeCpp - compile and run C++ code in Docker sandbox
server.tool(
  'executeCpp',
  'Compile and run C++ code in a sandboxed Docker container. Returns stdout and stderr.',
  {
    code: z.string().describe('C++ source code to compile and run'),
    stdin: z.string().optional().describe('Input to pipe to stdin'),
    timeout: z.number().optional().describe('Timeout in seconds (default: 10)'),
  },
  async ({ code, stdin, timeout }) => {
    try {
      const result = await runCpp(code, stdin, (timeout ?? 10) * 1000);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result, null, 2),
        }],
      };
    } catch (err: any) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ error: err.message }, null, 2),
        }],
      };
    }
  }
);

// 7. spawn - execute a shell command
server.tool(
  'spawn',
  'Execute a shell command and return output',
  {
    command: z.string().describe('The command to execute'),
    cwd: z.string().optional().describe('Working directory'),
    timeout: z.number().optional().describe('Timeout in milliseconds (default: 30000)'),
  },
  async ({ command, cwd, timeout }) => {
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd,
        timeout: timeout ?? 30000,
        maxBuffer: 1024 * 1024,
      });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ stdout: stdout.trim(), stderr: stderr.trim() }, null, 2),
        }],
      };
    } catch (err: any) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            error: err.message,
            stdout: err.stdout?.trim() ?? '',
            stderr: err.stderr?.trim() ?? '',
          }, null, 2),
        }],
      };
    }
  }
);

// 7. readFile - read file contents
server.tool(
  'readFile',
  'Read the contents of a file',
  {
    path: z.string().describe('Path to the file to read'),
  },
  async ({ path }) => {
    try {
      const content = await readFile(path, 'utf-8');
      return { content: [{ type: 'text', text: content }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error reading file: ${err.message}` }] };
    }
  }
);

// 8. writeFile - write content to a file
server.tool(
  'writeFile',
  'Write content to a file (creates or overwrites)',
  {
    path: z.string().describe('Path to the file to write'),
    content: z.string().describe('Content to write to the file'),
  },
  async ({ path, content }) => {
    try {
      await writeFile(path, content, 'utf-8');
      return { content: [{ type: 'text', text: `Successfully wrote to ${path}` }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error writing file: ${err.message}` }] };
    }
  }
);

// 9. updateFile - replace a string in a file
server.tool(
  'updateFile',
  'Replace occurrences of a string in a file',
  {
    path: z.string().describe('Path to the file to update'),
    oldString: z.string().describe('The string to find and replace'),
    newString: z.string().describe('The string to replace with'),
    replaceAll: z.boolean().optional().describe('Replace all occurrences (default: false)'),
  },
  async ({ path, oldString, newString, replaceAll }) => {
    try {
      let content = await readFile(path, 'utf-8');

      if (!content.includes(oldString)) {
        return { content: [{ type: 'text', text: `Error: oldString not found in ${path}` }] };
      }

      if (replaceAll) {
        content = content.split(oldString).join(newString);
      } else {
        content = content.replace(oldString, newString);
      }

      await writeFile(path, content, 'utf-8');
      return { content: [{ type: 'text', text: `Successfully updated ${path}` }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error updating file: ${err.message}` }] };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Codeforces MCP Server running on stdio');
}

main();
