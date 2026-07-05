import { spawn as spawnChild } from 'child_process';
import { writeFile, unlink } from 'fs/promises';
import { randomBytes } from 'crypto';
import { join } from 'path';

const TMP_DIR = '/tmp';

export async function runCpp(
  code: string,
  stdin?: string,
  timeoutMs = 10000
): Promise<{ stdout: string; stderr: string }> {
  const id = randomBytes(8).toString('hex');
  const cppFile = join(TMP_DIR, `sol_${id}.cpp`);

  await writeFile(cppFile, code);

  // Step 1: Compile
  const compile = await dockerRun(
    `g++ /code/sol_${id}.cpp -o /code/sol_${id} -std=c++17 -O2`,
    timeoutMs
  );
  if (compile.stderr) {
    await cleanup(cppFile);
    return { stdout: '', stderr: compile.stderr };
  }

  // Step 2: Run
  const run = await dockerRun(`/code/sol_${id}`, timeoutMs, stdin);
  await cleanup(cppFile);
  return run;
}

function dockerRun(
  cmd: string,
  timeoutMs: number,
  stdin?: string
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const args = [
      'run', '--rm',
      '-v', `${TMP_DIR}:/code`,
      '--memory=256m',
      '--cpus=1',
      'gcc:latest',
      'sh', '-c', cmd,
    ];

    const proc = spawnChild('docker', args, { timeout: timeoutMs });
    let stdout = '', stderr = '';

    proc.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    proc.stderr.on('data', (d: Buffer) => (stderr += d.toString()));

    if (stdin) proc.stdin.write(stdin);
    proc.stdin.end();

    proc.on('close', () => resolve({ stdout: stdout.trim(), stderr: stderr.trim() }));
    proc.on('error', (err) => resolve({ stdout: '', stderr: err.message }));
  });
}

async function cleanup(...files: string[]) {
  for (const f of files) {
    await unlink(f).catch(() => {});
  }
}
