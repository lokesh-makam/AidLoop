import { cleanupDemos } from "./services/demo";
import { app, errors } from "./routes/app";
import { config } from "./config";
import { reminders } from "./jobs/reminders";
app.use(errors);
app.listen(config.PORT, "127.0.0.1", () =>
  console.log("API http://localhost:" + config.PORT),
);
async function tick() {
  try {
    await reminders();
    await cleanupDemos();
  } catch (e) {
    console.error(
      "Reminder job failed. Check DynamoDB.",
      e instanceof Error ? e.name : "error",
    );
  }
  setTimeout(tick, 60000).unref();
}
void tick();
