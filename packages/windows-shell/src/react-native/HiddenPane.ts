import { createContext } from "react";

/** Whether a pane around this one is hidden. React Native Windows drops the native views in it. */
export const HiddenPane = createContext(false);
