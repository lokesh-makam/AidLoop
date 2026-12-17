import {createInterface} from "node:readline/promises"
import {Writable} from "node:stream"
import {appendFileSync,chmodSync} from "node:fs"
import {randomBytes} from "node:crypto"
import {initialize} from "../backend/src/database/db"
import {setup} from "../backend/src/auth/password"
import {get} from "../backend/src/repositories/store"
import {check} from "../backend/src/errors"
let hidden=false
const terminal=createInterface({input:process.stdin,output:new Writable({write(chunk,_encoding,next){if(!hidden)process.stdout.write(chunk);next()}}),terminal:true})
async function ask(prompt:string,secret=false){
 process.stdout.write(prompt)
 hidden=secret
 const answer=await terminal.question("")
 hidden=false
 if(secret)console.log()
 return answer
}
try{
 await initialize()
 if(!process.env.OTP_KEY){
 appendFileSync(".env","\nOTP_KEY="+randomBytes(32).toString("hex")+"\n",{mode:0o600})
 chmodSync(".env",0o600)
 }
 if(await get("meta","coordinator"))console.log("First coordinator already exists.")
 else{
 const name=await ask("Full name: ")
 const email=await ask("Email: ")
 const secret=await ask("Password (12–128 characters): ",true)
 check(await ask("Confirm password: ",true)===secret,"Passwords do not match.")
 await setup(name,email,secret)
 console.log("Coordinator created. Start or restart npm run dev.")
 }
}catch(e){console.error(e instanceof Error?e.message:"Setup failed");process.exitCode=1}finally{terminal.close()}
