import {initialize} from "./db"
import {table} from "../config"
try{await initialize();console.log(table,"ready")}catch(error){console.error("Check Docker and DB_PORT. DynamoDB Local initialization failed.",error);process.exitCode=1}
