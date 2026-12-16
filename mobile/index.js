/**
 * @format
 */
import './src/devOverlays'; // no-op except under CI's E2E Metro
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
