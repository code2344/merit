import { createApp } from "./app.js";
import { getConfig } from "./config.js";

createApp().listen(getConfig().PORT, () => {
  console.log(`Merit API listening on port ${getConfig().PORT}`);
});
