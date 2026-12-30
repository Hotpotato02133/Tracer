/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auditLogs from "../auditLogs.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_quota from "../lib/quota.js";
import type * as lib_views from "../lib/views.js";
import type * as organizations from "../organizations.js";
import type * as projects from "../projects.js";
import type * as retention from "../retention.js";
import type * as runs from "../runs.js";
import type * as secrets from "../secrets.js";
import type * as seed from "../seed.js";
import type * as storage from "../storage.js";
import type * as webhooks from "../webhooks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auditLogs: typeof auditLogs;
  crons: typeof crons;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/crypto": typeof lib_crypto;
  "lib/files": typeof lib_files;
  "lib/quota": typeof lib_quota;
  "lib/views": typeof lib_views;
  organizations: typeof organizations;
  projects: typeof projects;
  retention: typeof retention;
  runs: typeof runs;
  secrets: typeof secrets;
  seed: typeof seed;
  storage: typeof storage;
  webhooks: typeof webhooks;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
