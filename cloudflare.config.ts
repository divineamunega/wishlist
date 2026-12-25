export default {
  worker: {
    name: "wishlist",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    env: {
      DB: {
        type: "d1" as const,
        name: "wishlist-db",
        id: "22bc07cb-3c9d-4dc3-9993-f4b5fe0e803a",
      },
    },
  },
};
