"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
test("l'ouverture de la vraie fenêtre branche le contrôle natif de mise à jour", () => {
 const source = fs.readFileSync(path.join(__dirname, "..", "SDIS-Collegues.cs"), "utf8");
 const active = source.split(/\r?\n/).find(line => /^\s*Shown\s*\+=/.test(line));
 assert.ok(active, "Shown doit être du code actif, jamais commenté");
 assert.match(active, /if\(!previewOnly\)/);
 assert.match(active, /InitializeDashboard\(skipUpdate\)/);
 assert.match(source, /if\(skipUpdate\)Call\("status"\);else Call\("startup"\)/);
});