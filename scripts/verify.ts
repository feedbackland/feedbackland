import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { staticFoundations } from "./ci-gates";
import { foundations } from "./e2e/v0-foundations";
import { phaseOne } from "./e2e/v1-boot";
import { phaseThree } from "./e2e/v3-auth";
import { verifyOnboarding } from "./e2e/v18-onboarding";
import { verifyPrimaryCompose } from "./e2e/v2-compose-primary";
import { keylessEgress } from "./e2e/v16-egress";
import { verifyP12ReviewContracts } from "./e2e/p12-review-contracts";
import { verifyModelShapes } from "./e2e/v23-model-shapes";
import { aiFoundations } from "./e2e/v6a-foundations";
import { phaseFive } from "./e2e/v4-backup";
import { verifyBackupUpgrade } from "./e2e/p13-backups";
import { phaseFour } from "./e2e/v4-social";
import { phaseTwo } from "./e2e/v2-surfaces";
import { removal } from "./e2e/v14-tenancy";
import { command } from "./e2e/run";
import { inspectImage } from "../lib/images/container-limits";
import {
  completePhaseSix,
  operatorEvidence,
  screenshotDigest,
  screenshots,
} from "../ci/phase-six-contract.mjs";

async function main() {
  const { values } = parseArgs({
    options: {
      phase: { type: "string" },
      image: { type: "string" },
      artifacts: { type: "string" },
      "calibration-report": { type: "string" },
      "calibration-approval": { type: "string" },
    },
    strict: true,
  });
  if (
    !["0", "1", "2", "3", "4", "5", "6a", "6b", "6"].includes(
      values.phase ?? "",
    ) ||
    !values.image ||
    !values.artifacts
  ) {
    throw new Error(
      "Usage: npm run verify -- --phase 0|1|2|3|4|5|6a|6b|6 --image feedbackland:ci --artifacts artifacts/self-hosting",
    );
  }
  const phase = values.phase?.startsWith("6") ? 6 : Number(values.phase);
  if (
    (values["calibration-report"] || values["calibration-approval"]) &&
    (values.phase !== "6" ||
      !values["calibration-report"] ||
      !values["calibration-approval"])
  )
    throw new Error(
      "Measured verification requires phase 6, a calibration report and its heading approval",
    );
  const runId = `p0${phase + 1}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  // Resolve once for every group, so a retag cannot mix builds during the run.
  const image = JSON.parse(
    await command("docker", ["image", "inspect", values.image]),
  )[0].Id as string;
  const directory = resolve(values.artifacts, runId);
  await mkdir(directory, { recursive: true });
  const rows: {
    check: string;
    status: string;
    evidence?: unknown;
    error?: string;
  }[] = [];
  const save = async (status: "running" | "passed" | "failed") => {
    let captures: Record<string, string> | undefined;
    if (values.phase === "6" && status === "passed") {
      completePhaseSix(rows, image, process.env.SOURCE_COMMIT || null);
      captures = {};
      for (const name of screenshots) {
        const path = resolve(directory, name);
        if (!(await lstat(path)).isFile())
          throw new Error("Missing browser screenshot " + name);
        const bytes = await readFile(path);
        if (inspectImage(bytes).contentType !== "image/png")
          throw new Error("Expected PNG screenshot " + name);
        captures[name] = screenshotDigest(bytes);
      }
    }
    await writeFile(
      resolve(directory, "summary.json"),
      JSON.stringify(
        {
          runId,
          phase: phase === 6 ? values.phase : phase,
          image,
          status,
          checks: rows,
          ...(values.phase === "6" && {
            operatorEvidence,
            screenshots: captures,
          }),
          futurePhases:
            values.phase === "6"
              ? "Phases 7–10 require separate release evidence."
              : values.phase === "6b"
                ? "Independent release evidence and live provider measurements are scheduled for P12."
                : phase >= 6
                  ? "AI onboarding and configuration controls are scheduled for P11."
                  : phase >= 5
                    ? "AI and search are scheduled for later phases."
                    : phase >= 4
                      ? "Uploads, AI and exact/semantic search remain unavailable; no later gate is counted as passed."
                      : phase >= 3
                        ? "Social sign-in/recovery, uploads, AI and exact/semantic search remain unavailable; no later gate is counted as passed."
                        : "Authentication/setup, uploads, AI and exact/semantic search are not yet available; no later gate is counted as passed.",
        },
        null,
        2,
      ) + "\n",
    );
  };
  const check = async (name: string, action: () => Promise<unknown>) => {
    try {
      const evidence = await action();
      rows.push({ check: name, status: "passed", evidence });
      console.log(`PASS ${name}`);
    } catch (error) {
      rows.push({
        check: name,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      await save(
        rows.some((row) => row.status === "failed") ? "failed" : "running",
      );
    }
  };
  try {
    await check("static/import-boundaries", staticFoundations);
    if (values.phase !== "0")
      await check("static/removal-configuration", removal);
    await foundations(image, runId, check);
    if (values.phase !== "0") await phaseOne(image, runId, check);
    if (phase >= 2) await phaseTwo(image, directory, check);
    if (phase >= 3) await phaseThree(image, runId, directory, check);
    if (phase >= 4)
      await phaseFour(image, runId, directory, check, values.phase === "6");
    if (phase >= 5) await phaseFive(image, runId, directory, check);
    if (values.phase === "6") {
      await check(
        "V4/V22 scheduled backups and PostgreSQL 17 to 18 restore",
        () => verifyBackupUpgrade(image),
      );
      await check("V2/V11/V16 keyless primary flow and observed egress", () =>
        keylessEgress(image),
      );
      await check("V2/V11/V13 Compose browser and index transitions", () =>
        verifyPrimaryCompose(
          image,
          values["calibration-report"],
          values["calibration-approval"],
        ),
      );
      await check("P12 review contracts", verifyP12ReviewContracts);
      await check(
        "V23 independent fixtures and maximum model request shapes",
        verifyModelShapes,
      );
    }
    if (phase >= 6)
      await check(
        "V8/V11/V12/V13/V20/V21 OpenRouter, content, durable search and background insights",
        () => aiFoundations(runId, image, values.phase === "6"),
      );
    if (values.phase === "6b" || values.phase === "6")
      await check(
        "V18/V21/V23 AI onboarding, concurrent configuration and mounted status",
        () => verifyOnboarding(image),
      );
    await save("passed");
  } catch (error) {
    await save("failed");
    throw error;
  }
  console.log(`Evidence: ${directory}`);
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
