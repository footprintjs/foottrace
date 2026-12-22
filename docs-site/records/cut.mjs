// The night again, but this time somebody pulls the plug: node cut.mjs <file> <list as JSON>
// The record goes to the file while the flow runs. The program is killed when its fourth step begins.
import { FlowChartExecutor } from 'footprintjs';
import { fileSink } from 'footprintjs/sinks';
import { chart } from './night.mjs';

const [file, list] = process.argv.slice(2);
const executor = new FlowChartExecutor(chart, { sink: fileSink(file) });
executor.attachScopeRecorder({
  id: 'plug',
  onStageStart({ stageId }) {
    if (stageId !== 'no-town') return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); // time for the disk to take what it was given
    process.kill(process.pid, 'SIGKILL');
  },
});
await executor.run({ input: { list: JSON.parse(list) } });
