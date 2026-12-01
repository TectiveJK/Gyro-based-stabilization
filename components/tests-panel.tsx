"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FIELD_TESTS, type TestRecord } from "@/lib/tests-catalog"

export function TestsPanel({
  records,
  onSave,
  onNote,
  onClear,
}: {
  records: Record<string, TestRecord>
  onSave: (id: string) => void
  onNote: (id: string, note: string) => void
  onClear: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Field tests</h3>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Fly the named condition, then save. The number is the residual jitter of the feed that is on screen at that
            moment. It is not a simulated score.
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={download(records)}>
            Download log
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            Clear log
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-white/10">
              <th className="py-2 pr-3 font-medium">Test</th>
              <th className="py-2 pr-3 font-medium">Scenario</th>
              <th className="py-2 pr-3 font-medium">What to look at</th>
              <th className="py-2 pr-3 font-medium">Residual</th>
              <th className="py-2 pr-3 font-medium">Note</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {FIELD_TESTS.map((test) => {
              const record = records[test.id]
              return (
                <tr key={test.id} className="border-b border-white/5 align-top">
                  <td className="py-3 pr-3 font-medium tabular-nums">{test.id}</td>
                  <td className="py-3 pr-3">{test.scenario}</td>
                  <td className="py-3 pr-3 text-muted-foreground">{test.objective}</td>
                  <td className="py-3 pr-3 tabular-nums">
                    {record?.residual == null ? "—" : `${Math.round(record.residual * 100)}%`}
                    {record?.at ? <span className="mt-1 block text-xs text-muted-foreground">{record.at}</span> : null}
                  </td>
                  <td className="py-3 pr-3">
                    <Input
                      value={record?.note ?? ""}
                      onChange={(event) => onNote(test.id, event.target.value)}
                      aria-label={`Note for ${test.id}`}
                      placeholder="Wind, gain change, crop…"
                    />
                  </td>
                  <td className="py-3">
                    <Button type="button" size="sm" variant="outline" onClick={() => onSave(test.id)}>
                      Save
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function download(records: Record<string, TestRecord>) {
  return () => {
    const rows = FIELD_TESTS.map((test) => ({
      ...test,
      residual: records[test.id]?.residual ?? null,
      note: records[test.id]?.note ?? "",
      at: records[test.id]?.at ?? null,
    }))
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "refly-eis-field-log.json"
    link.click()
    URL.revokeObjectURL(url)
  }
}
