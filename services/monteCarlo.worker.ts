import {
  PlackettLuceRunnerInput,
  runJointPlackettLuceMonteCarlo,
} from './plackettLuceEngine';

export interface MonteCarloWorkerRequest {
  requestId: string;
  raceId: string;
  modelVersion: string;
  iterations: number;
  paceRegimeWeights: { slow: number; normal: number; hot: number };
  runners: PlackettLuceRunnerInput[];
}

export interface MonteCarloWorkerResponse {
  requestId: string;
  seed: number;
  iterations: number;
  summaries: Array<[string, ReturnType<typeof runJointPlackettLuceMonteCarlo>['byHorseId'] extends Map<string, infer V> ? V : never]>;
  sampledOrders: {
    mostLikely: string[];
    singleDraw: string[];
    randomDraw: string[];
  };
}

if (typeof self !== 'undefined' && typeof (self as any).postMessage === 'function') {
  self.onmessage = (event: MessageEvent<MonteCarloWorkerRequest>) => {
    const req = event.data;
    const result = runJointPlackettLuceMonteCarlo(req.runners, {
      raceId: req.raceId,
      modelVersion: req.modelVersion,
      iterations: req.iterations,
      paceRegimeWeights: req.paceRegimeWeights,
    });
    const payload: MonteCarloWorkerResponse = {
      requestId: req.requestId,
      seed: result.seed,
      iterations: result.iterations,
      summaries: Array.from(result.byHorseId.entries()),
      sampledOrders: result.sampledOrders,
    };
    (self as any).postMessage(payload);
  };
}
