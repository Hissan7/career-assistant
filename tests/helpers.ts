import { readFileSync } from "node:fs";
import path from "node:path";

export const fixture = (name: string) => readFileSync(path.join(__dirname, "..", "sample-data", name), "utf8");
export const binaryFixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name));
