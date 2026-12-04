import { threadCpuUsage } from 'node:process';

export function startThreadTimer(): () => number {
  const started = threadCpuUsage();
  return () => {
    const { user, system } = threadCpuUsage(started);
    return (user + system) / 1000;
  };
}
