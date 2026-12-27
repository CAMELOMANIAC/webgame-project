"use strict";

const app = require("../dist/apps/server/src/app.js");

module.exports = app.default ?? app;
