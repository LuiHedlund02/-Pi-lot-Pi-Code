// Local entry point for the Expo mobile app.
//
// We don't use the default `node_modules/expo/AppEntry.js` because it does
// `import App from '../../App'`, which assumes a flat (npm/yarn classic)
// node_modules layout. In a pnpm monorepo the `expo` package lives deep
// inside `.pnpm/<hash>/node_modules/expo/`, so the relative import lands on
// a non-existent path and Metro fails to bundle.
//
// Creating our own entry file and registering the root component ourselves
// is the Expo-recommended fix for pnpm/monorepo setups. See:
// https://docs.expo.dev/guides/monorepos/
import { registerRootComponent } from "expo";
import App from "./App";

registerRootComponent(App);
