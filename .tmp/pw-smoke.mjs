import { chromium, devices } from "@playwright/test";
console.log("loaded test");
const b = await chromium.launch({ headless: true });
console.log("launched");
await b.close();
console.log("done");
