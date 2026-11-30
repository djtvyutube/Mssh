#!/usr/bin/env node
"use strict";

const path = require("node:path");
const cliPath = path.resolve(__dirname, "..", "dist", "cli.js");

require(cliPath);
