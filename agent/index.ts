import { google } from '@ai-sdk/google';
import { generateText, streamText, stepCountIs } from 'ai';
import 'dotenv/config';
import { tools } from './tools/index.ts';

const MODEL_NAME = "gemini-2.5-flash";

type ToolName = keyof typeof tools;

function isToolName(name: string): name is ToolName {
  return name in tools;
}

const result =   streamText({
  model: google(MODEL_NAME), // or openai('gpt-5.4'), google('gemini-3-flash'), etc.
  // prompt: 'please provide details of codeforces user "darsh.py" in json format you have to use the tool getUserDetails for that',
  messages: [
    {
      role: 'system',
      content: 'You are a helpful assistant that can write to file '
    },
    {
      role: 'user',
      content: 'write to fille named "hello.txt" the content "Hello, world!"'
    }
  ],
  tools: tools,
  

});
for await (const chunk of result.fullStream) {
  if(chunk.type === 'tool-call'){
    console.log(`${chunk.toolCallId} Tool called: ${chunk.toolName} with input: ${JSON.stringify(chunk.input)}`);
    // suppose here i was calling the tool and getting the result and then sending it back to the model in message array , maybe its db update call so isnt it repeated and messed up the db
    // if (!isToolName(chunk.toolName)) {
    //   throw new Error(`Unknown tool: ${chunk.toolName}`);
    // }

    // const selectedTool = tools[chunk.toolName];
    // await  selectedTool.execute?.(chunk.input as never, {
    //   toolCallId: chunk.toolCallId,
    //   messages: [],
    // });
  }else if(chunk.type === 'text-delta'){
    process.stdout.write(chunk.text);
  }
}


// console.log(result.staticToolCalls);
