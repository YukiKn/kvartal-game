// Loaded only in the child process of the local benchmark.
setInterval(() => process.send?.(process.memoryUsage()), 50).unref()
