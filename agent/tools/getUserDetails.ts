import {tool} from 'ai'
import {z} from 'zod'
export const getUserDetails =tool({
  description: 'Get user details by username',
  inputSchema: z.object({
    name: z.string().describe('The username of the codeforces user to search for '),
  }),
  execute:async({name})=>{
    const response = await fetch(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(name)}`)
    const data = await response.json()
    if(data.status === 'OK'){
      return JSON.stringify(data.result[0])
    }else{
      return `Error fetching user details: ${data.comment || 'Unknown error'} ${data.status??''}`
    }
  }
})