// Classic worker loads the compiler only for an explicit local project review.
self.onmessage = async ({ data }) => {
  try {
    importScripts("/lib/typescript.js");
    const { analyzeProject } = await import("./project.js");
    const result = await analyzeProject(self.ts, data, (complete, total) =>
      self.postMessage({ complete, total }),
    );
    self.postMessage({ result });
  } catch {
    self.postMessage({ failed: true });
  }
};
