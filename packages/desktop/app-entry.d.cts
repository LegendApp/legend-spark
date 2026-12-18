import type { ComponentType } from "react";
/**
 * Registers the application's root component as React Native's "main" component.
 * Pass a function so secondary JavaScript runtimes never evaluate the application:
 * `registerApp(() => require("./App").default)`. macOS production builds use React Native's
 * AppRegistry directly when no Expo package is reachable, and Expo's registerRootComponent
 * otherwise (macos.expoModules in desktop.config.json). Expo loads before the application.
 */
export function registerApp(load: () => ComponentType<any>): void;
