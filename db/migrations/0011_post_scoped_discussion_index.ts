import "server-only";

// Repair boards that already applied the earlier, unscoped version of 0010.
// Fresh installations keep the index built by 0010 without a second rebuild.
export { up } from "./0010_discussion_index";
