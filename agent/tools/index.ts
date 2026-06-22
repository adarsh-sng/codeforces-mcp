import { getUserDetails } from "./getUserDetails.ts";
import { tool } from "ai";
import { z } from "zod";

export const tools = {
  getUserDetails,

  writeToFile: tool({
    description: "Write content to a file with given filename",
    inputSchema: z.object({
      filename: z.string().describe("The name of the file to write to"),
      content: z.string().describe("The content to write to the file"),
    }),

    // execute: async ({ filename, content }) => {
    //   // In a real implementation, you would write to the filesystem here.
    //   // For this example, we'll just simulate it with a console log.
    //   console.log(`Writing to file ${filename}: ${content}`);
    //   return `Content written to ${filename}`;
    // },
  }),
};