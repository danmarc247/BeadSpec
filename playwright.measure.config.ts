import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Measures edges, control heights and gaps in every view. See tests/ui/alignment.measure.ts.
export default defineConfig(base, { testMatch: "alignment.measure.ts" });
