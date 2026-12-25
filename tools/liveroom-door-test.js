// The live room [liveroom]: the door between the glass and the desk, and the guitar's seams. tools/liveroom/suite.js is the runner and says which modules
// these are and how to run them (ONLY=, PAGES=0, LEVELS=0).
import { runSuite } from './liveroom/suite.js';

await runSuite('liveroom-door');
