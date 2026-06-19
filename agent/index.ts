import { google } from '@ai-sdk/google';
import { generateText } from 'ai';
import 'dotenv/config';

const MODEL_NAME = "gemini-2.5-flash";
const result = await generateText({
  model: google(MODEL_NAME j), // or openai('gpt-5.4'), google('gemini-3-flash'), etc.
  prompt: 'Hello!',
});
console.log(result.finishReason);