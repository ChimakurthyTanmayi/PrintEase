export interface SimulatedAgentState {
  mode: 'simulated';
  agentId: string;
  printerName: string;
  status: 'Connected (Simulated)';
  lastHeartbeatAt: string;
  note: string;
}

export function getSimulatedPrintAgentStatus(shopId: string): SimulatedAgentState {
  return {
    mode: 'simulated',
    agentId: `sim-agent-${shopId.slice(0, 8)}`,
    printerName: 'Canon imageRUNNER C3226i (Simulated MVP)',
    status: 'Connected (Simulated)',
    lastHeartbeatAt: new Date().toISOString(),
    note: 'Simulated local print service. Browsers cannot access OS print queues silently; a future Python print agent will poll approved jobs via signed API tokens.',
  };
}
