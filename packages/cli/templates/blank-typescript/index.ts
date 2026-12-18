// Background runtimes evaluate this file too; the function keeps them from loading App.
require("@legendapp/spark/app-entry").registerApp(() => require("./App").default);
