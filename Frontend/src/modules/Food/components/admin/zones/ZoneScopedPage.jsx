import { Fragment, useEffect, useRef } from "react"
import { Loader2 } from "lucide-react"
import AdminZoneSelect from "@food/components/admin/zones/AdminZoneSelect"
import { getZoneId, getZoneLabel, useAdminZoneFilter } from "@food/hooks/useAdminZoneFilter"

/**
 * A settings page with its own values per zone: a zone picker above the page.
 * The page body is remounted when the zone changes, so a slow reply for one
 * zone can never be saved into another.
 *
 * `defaultLabel` names the choice without a zone; leave it out when a zone is
 * required. `selectFirst` opens the page on the first zone.
 */
export default function ZoneScopedPage({ defaultLabel = null, selectFirst = false, children }) {
  const { zones, zonesLoading, zoneId, setZoneId } = useAdminZoneFilter()
  const opened = useRef(false)

  // With a default choice the first zone is picked once; without one, whenever none is picked.
  const pickFirst = selectFirst && !zoneId && zones.length > 0 && (defaultLabel === null || !opened.current)

  useEffect(() => {
    if (zonesLoading) return
    if (pickFirst) setZoneId(getZoneId(zones[0]))
    opened.current = true
  }, [zonesLoading, pickFirst, zones, setZoneId])

  if (zonesLoading || pickFirst) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
      </div>
    )
  }

  const zoneNameById = new Map(zones.map((zone) => [getZoneId(zone), getZoneLabel(zone)]))

  return (
    <div className="min-h-screen bg-slate-50">
      {zones.length > 0 && (
        <div className="px-4 pt-4 lg:px-6 lg:pt-6">
          <div className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:gap-3">
            <span className="text-sm font-semibold text-slate-700">Settings for</span>
            <AdminZoneSelect value={zoneId} onChange={setZoneId} zones={zones} allLabel={defaultLabel} />
          </div>
        </div>
      )}
      <Fragment key={zoneId || "default"}>
        {children({ zoneId, zoneName: zoneNameById.get(zoneId) || "", zoneNameById })}
      </Fragment>
    </div>
  )
}
