// The live room [liveroom]: every checks module in tools/liveroom/. tools/liveroom/suite.js is the runner and says how to
// run them (ONLY=, PAGES=0, LEVELS=0).
import { runSuite } from './liveroom/suite.js';

await runSuite('liveroom');
