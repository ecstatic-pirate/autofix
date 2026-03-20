#!/usr/bin/env node

import { mkdirSync, copyFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { homedir } from "os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const skillDir = join(homedir(), ".claude", "skills", "autofix");
const source = join(__dirname, "SKILL.md");
const dest = join(skillDir, "SKILL.md");

// Create skill directory
mkdirSync(skillDir, { recursive: true });

// Copy SKILL.md
copyFileSync(source, dest);

console.log(`\n  ✓ autofix skill installed to ${skillDir}\n`);
console.log("  usage:");
console.log('    /autofix "rate limiter crashes when Redis is unreachable"');
console.log('    /autofix --from-rootcause');
console.log('    "just fix it"\n');
console.log("  chains with /rootcause: npx rootcause-skill\n");
