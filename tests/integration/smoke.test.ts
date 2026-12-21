import { describe, expect, it } from "vitest";
import pg from "pg";

describe("base de test", () => {
  it("se connecte à erp_test avec erp_app", async () => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const { rows } = await client.query("SELECT current_user, current_database()");
    await client.end();
    expect(rows[0]).toEqual({ current_user: "erp_app", current_database: "erp_test" });
  });
});
