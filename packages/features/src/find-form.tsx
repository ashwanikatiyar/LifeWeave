/** Birth year and country. Used on the opening screen and wherever the visitor changes them. */
import { Button, CountryPicker, yearProblem, YearField } from "@lifeweave/ui";
import { useState } from "react";
import type { FeatureContext, Person } from "./contract.ts";
import { FIRST_BIRTH_YEAR } from "./person.ts";

export function FindForm({ ctx, onDone, action = "Find my strand", up }: { ctx: FeatureContext; onDone: (p: Person) => void; action?: string; up?: boolean }) {
  const have = ctx.store.getState().person;
  const last = ctx.config.span.lastYear;
  const [year, setYear] = useState(have ? String(have.year) : "");
  const [country, setCountry] = useState<string | null>(have?.country ?? null);
  const [tried, setTried] = useState(false);
  const typed = Number(year);
  const problem = typed > last && typed <= last + 5 ? `The data ends in ${last}, so that generation is not on the cable yet` : yearProblem(year, FIRST_BIRTH_YEAR, last);
  return (
    <form
      style={{ display: "grid", gridTemplateColumns: "118px minmax(0, 1fr)", gap: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!problem && country) onDone({ year: typed, country });
      }}
    >
      <YearField value={year} onChange={setYear} min={FIRST_BIRTH_YEAR} max={last} error={null} />
      <CountryPicker table={ctx.regions} value={country} onChange={setCountry} label="Country" up={up} />
      {tried && (problem || !country) && (
        <div className="lw-error" role="alert" style={{ gridColumn: "1 / -1", margin: 0 }}>
          {problem ?? "Choose a country from the list"}
        </div>
      )}
      <Button main type="submit" className="wide" style={{ gridColumn: "1 / -1" }}>
        {action}
      </Button>
    </form>
  );
}
