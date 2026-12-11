/** Loads the name statistics from public/data/names.json for tests and scripts (the browser's
 *  worker fetches them instead). Import it for its effect. */
import { readFileSync } from "node:fs";
import { setNameData } from "../names";

setNameData(JSON.parse(readFileSync(new URL("../../../public/data/names.json", import.meta.url), "utf8")));
