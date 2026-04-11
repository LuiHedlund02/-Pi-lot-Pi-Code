import { execFileSync } from "node:child_process";
import os from "node:os";

function parseEnvOutput(output: string): Record<string, string> {
  const env: Record<string, string> = {};

  for (const line of output.split(/\r?\n/)) {
    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1);
    if (!key) {
      continue;
    }

    env[key] = value;
  }

  return env;
}

export function syncShellEnvironment(): NodeJS.ProcessEnv {
  if (process.platform === "win32") {
    return process.env;
  }

  try {
    const output =
      process.platform === "darwin"
        ? execFileSync("/usr/bin/login", ["-f", os.userInfo().username, "-c", "env"], {
            encoding: "utf8",
            env: {
              ...process.env,
              SHELL: process.env.SHELL ?? "/bin/zsh",
            },
          })
        : execFileSync(process.env.SHELL ?? "/bin/bash", ["-li", "-c", "env"], {
            encoding: "utf8",
            env: process.env,
          });

    for (const [key, value] of Object.entries(parseEnvOutput(output))) {
      process.env[key] = value;
    }
  } catch (error) {
    console.warn("Failed to sync shell environment", error);
  }

  return process.env;
}
