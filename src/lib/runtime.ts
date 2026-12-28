/**
 * Client-safe runtime flags. Next.js inlines these at build time:
 * development builds get the developer aids (e.g. the localhost /
 * APP_ORIGIN warning), production builds do not.
 */
export const IS_DEVELOPMENT = process.env.NODE_ENV === "development";
