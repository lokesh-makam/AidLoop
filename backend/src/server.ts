import {app,errors} from "./routes/app"
import {config} from "./config"
app.use(errors)
app.listen(config.PORT,"127.0.0.1",()=>console.log("API http://localhost:"+config.PORT))
