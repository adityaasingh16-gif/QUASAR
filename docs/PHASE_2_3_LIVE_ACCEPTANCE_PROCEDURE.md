# Phase 2/3 live acceptance procedure

Run from Windows PowerShell in the project folder while the existing development servers are running. These checks read the campus API and submit route calculations. The route endpoint performs reads in a repeatable-read transaction and does not persist a route. No migration, import or database initialization is required.

## Environment

The backend defaults to port 3001 and accepts a different port through `PORT`. The frontend defaults to port 3000 and proxies `/api/v1` to port 3001. Adjust `$base` below if the backend uses another port. The backend requires the already configured `QUASAR_APP_DATABASE_URL` in its process environment. Do not print it or copy it into this procedure.

The frontend uses the API only when `VITE_QUASAR_DATA_SOURCE=api` is set in its process environment at startup. If the running frontend already uses that mode, no restart is needed. If it does not, restart only that frontend when convenient using the commands below. Backend code changes require the running backend to be restarted through its existing configured launch process. Avoid duplicate servers.

```powershell
# Only if the frontend needs to be started or restarted in API mode:
$env:VITE_QUASAR_DATA_SOURCE = 'api'
npm run dev --prefix frontend
```

## Route contract

`POST /api/v1/routes/compute` takes JSON with `fromNodeId` (a navigation node ID), `toTargetId` (a room ID, without the `@floor` suffix), and `accessible` (a Boolean). Optional `targetType` may be `room`. Event routing is not implemented.

The response contains `routeId`, `algorithmVersion`, the request fields, `revisions` with `navigation` and null `conditions`/`events`, `metres`, `accessibilityStatus`, `warnings`, `floorsTraversed`, `graphNodeIds`, `nodes`, `steps` and `appliedConditions`. Graph IDs identify actual vertices. Expanded `nodes` also include synthetic bends with coordinates. Steps contain `text` and `floor`. Distance is the sum of source edge distances, without the lift boarding routing penalty.

The source benchmark uses `F0-012@0` to room `F0-001`. Other source IDs used below are `F0-001@0`, room `F0-012`, `ent@0`, `rmp@0` and room `F1-101`. Check these against the live graph before interpreting results.

## Run the checks

Paste the entire block into PowerShell. It uses the existing API and stops on a failed assertion. It does not print connection settings or the full graph.

```powershell
& {
  $ErrorActionPreference = 'Stop'
  Add-Type -AssemblyName System.Net.Http
  $base = 'http://127.0.0.1:3001'
  $client = [System.Net.Http.HttpClient]::new()
  $client.Timeout = [TimeSpan]::FromSeconds(20)

  function Assert-Quasar([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
  }

  function Invoke-QuasarRequest {
    param([string]$Path, [string]$Method = 'GET', $Payload = $null,
          [string]$Tag = '', [string]$Origin = $base)
    $request = [System.Net.Http.HttpRequestMessage]::new(
      [System.Net.Http.HttpMethod]::new($Method), ($Origin + $Path))
    $response = $null
    try {
      if ($Tag) {
        [void]$request.Headers.TryAddWithoutValidation('If-None-Match', $Tag)
      }
      if ($null -ne $Payload) {
        $json = ConvertTo-Json -InputObject $Payload -Depth 8 -Compress
        $request.Content = [System.Net.Http.StringContent]::new(
          $json, [System.Text.Encoding]::UTF8, 'application/json')
      }
      $response = $client.SendAsync($request).GetAwaiter().GetResult()
      $text = if ($null -ne $response.Content) {
        $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
      } else { '' }
      $body = $null
      if ($text) { $body = ConvertFrom-Json -InputObject $text }
      $etag = if ($response.Headers.ETag) { $response.Headers.ETag.ToString() } else { '' }
      $revision = if ($response.Headers.Contains('X-Campus-Revision')) {
        @($response.Headers.GetValues('X-Campus-Revision'))[0]
      } else { '' }
      [pscustomobject]@{ Status = [int]$response.StatusCode; Tag = $etag
        Revision = $revision; Body = $body }
    } finally {
      if ($response) { $response.Dispose() }
      $request.Dispose()
    }
  }

  function Test-QuasarRoute($Route, $Graph, $ById) {
    $ids = @($Route.graphNodeIds)
    Assert-Quasar ($ids.Count -gt 0) 'Route has no graph nodes.'
    $points = [System.Collections.Generic.List[object]]::new()
    $edges = [System.Collections.Generic.List[object]]::new()
    $points.Add($ById[$ids[0]])
    $distance = 0.0
    for ($i = 0; $i -lt $ids.Count - 1; $i++) {
      $a = $ids[$i]; $b = $ids[$i + 1]
      $matches = @($Graph.edges | Where-Object {
        ($_.a -eq $a -and $_.b -eq $b) -or ($_.a -eq $b -and $_.b -eq $a)
      })
      Assert-Quasar ($matches.Count -eq 1) 'Missing or ambiguous graph edge.'
      $edge = $matches[0]
      $edges.Add($edge)
      $distance += [double]$edge.m
      $via = @()
      if ($null -ne $edge.via) { $via = @($edge.via) }
      if ($edge.a -ne $a) { [array]::Reverse($via) }
      foreach ($p in $via) {
        $points.Add([pscustomobject]@{ floor = $ById[$a].floor; x = $p[0]; z = $p[1] })
      }
      $points.Add($ById[$b])
    }
    Assert-Quasar ([Math]::Abs($distance - [double]$Route.metres) -lt 0.00001) 'Distance differs from edge sum.'
    Assert-Quasar ($points.Count -eq @($Route.nodes).Count) 'Expanded point count differs.'
    for ($i = 0; $i -lt $points.Count; $i++) {
      $p = $points[$i]; $q = $Route.nodes[$i]
      Assert-Quasar ($p.floor -eq $q.floor -and
        [Math]::Abs([double]$p.x - [double]$q.x) -lt 0.00001 -and
        [Math]::Abs([double]$p.z - [double]$q.z) -lt 0.00001) 'Expanded geometry differs.'
    }
    if ($Route.accessible) {
      foreach ($edge in $edges) {
        Assert-Quasar ($edge.accessible -and $edge.kind -ne 'stair') 'Step-free route uses an excluded edge.'
      }
    }
    $floors = @()
    foreach ($id in $ids) {
      $level = $ById[$id].floor
      if ($floors.Count -eq 0 -or $floors[-1] -ne $level) { $floors += $level }
    }
    Assert-Quasar (($floors -join ',') -eq ($Route.floorsTraversed -join ',')) 'Floor sequence differs.'
    Assert-Quasar (@($Route.steps).Count -gt 0) 'Directions are missing.'
    foreach ($step in $Route.steps) {
      Assert-Quasar ($step.text -and $floors -contains $step.floor) 'Invalid direction step.'
    }
    foreach ($kind in @('stair', 'lift')) {
      if (@($edges | Where-Object { $_.kind -eq $kind }).Count -gt 0) {
        Assert-Quasar (@($Route.steps | Where-Object { $_.text -like ('Take the *' + $kind + '*') }).Count -gt 0) 'Vertical direction is missing.'
      }
    }
    [pscustomobject]@{ Metres = $distance; GraphNodes = $ids.Count
      Points = $points.Count; Steps = @($Route.steps).Count
      EdgeKinds = (($edges | Select-Object -ExpandProperty kind -Unique) -join ', ') }
  }

  try {
    $health = Invoke-QuasarRequest '/api/v1/health'
    Assert-Quasar ($health.Status -eq 200 -and $health.Body.status -eq 'ok') 'Backend health failed.'
    $graph = Invoke-QuasarRequest '/api/v1/navigation/graph'
    Assert-Quasar ($graph.Status -eq 200) 'Graph request failed.'
    $byId = @{}
    foreach ($n in $graph.Body.nodes) { $byId[$n.id] = $n }
    foreach ($id in @('F0-012@0','F0-001@0','ent@0','rmp@0','F1-101@1')) {
      Assert-Quasar ($byId.ContainsKey($id)) ('Missing node: ' + $id)
    }
    Assert-Quasar ($byId['F0-001@0'].ref -eq 'F0-001' -and
      $byId['F1-101@1'].ref -eq 'F1-101') 'Room references differ.'

    $conditional = Invoke-QuasarRequest '/api/v1/navigation/graph' -Tag $graph.Tag
    Assert-Quasar ($graph.Tag -and $conditional.Status -eq 304) 'Matching ETag did not return 304.'
    Assert-Quasar ($conditional.Revision -eq $graph.Revision) '304 revision differs.'
    $different = Invoke-QuasarRequest '/api/v1/navigation/graph' -Tag 'W/"navigation-not-current"'
    Assert-Quasar ($different.Status -eq 200) 'Different ETag did not return 200.'
    Assert-Quasar ($graph.Tag -eq ('W/"' + $graph.Revision + '"')) 'ETag and revision disagree.'

    $request = @{ fromNodeId = 'F0-012@0'; toTargetId = 'F0-001'; accessible = $false }
    $result = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload $request
    Assert-Quasar ($result.Status -eq 200) 'Benchmark route failed.'
    $route = $result.Body
    Assert-Quasar ($graph.Revision -eq ('navigation-' + $route.revisions.navigation)) 'Graph changed; rerun checks.'
    $summary = Test-QuasarRoute $route $graph.Body $byId
    Assert-Quasar ([Math]::Round($summary.Metres, 2) -eq 87.01 -and
      $summary.GraphNodes -eq 29 -and $summary.Points -eq 44 -and
      $summary.Steps -eq 10) 'Benchmark differs.'
    $summary

    $reverse = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload @{
      fromNodeId = 'F0-001@0'; toTargetId = 'F0-012'; accessible = $false }
    Assert-Quasar ($reverse.Status -eq 200) 'Reverse route failed.'
    Assert-Quasar ($reverse.Body.revisions.navigation -eq $route.revisions.navigation) 'Graph changed; rerun.'
    $null = Test-QuasarRoute $reverse.Body $graph.Body $byId
    Assert-Quasar (@($reverse.Body.nodes).Count -eq @($route.nodes).Count) 'Reverse length differs.'
    for ($i = 0; $i -lt $route.nodes.Count; $i++) {
      $a = $route.nodes[$i]; $b = $reverse.Body.nodes[$route.nodes.Count - 1 - $i]
      Assert-Quasar ($a.floor -eq $b.floor -and $a.x -eq $b.x -and $a.z -eq $b.z) 'Reverse geometry differs.'
    }

    foreach ($case in @(
      @{ fromNodeId = 'ent@0'; toTargetId = 'F1-101'; accessible = $false },
      @{ fromNodeId = 'rmp@0'; toTargetId = 'F1-101'; accessible = $true }
    )) {
      $cross = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload $case
      Assert-Quasar ($cross.Status -eq 200) 'Cross-floor route failed.'
      Assert-Quasar ($cross.Body.revisions.navigation -eq $route.revisions.navigation) 'Graph changed; rerun.'
      $crossSummary = Test-QuasarRoute $cross.Body $graph.Body $byId
      Assert-Quasar (@($cross.Body.floorsTraversed).Count -gt 1) 'Expected a floor transition.'
      $crossSummary
      $cross.Body.steps | Format-Table floor, text -AutoSize
    }

    $noStepFree = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload @{
      fromNodeId = 'ent@0'; toTargetId = 'F1-101'; accessible = $true }
    Assert-Quasar ($noStepFree.Status -eq 422 -and $noStepFree.Body.error.code -eq 'NO_PATH') 'Expected no traced step-free path.'
    $missing = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload @{
      fromNodeId = 'missing'; toTargetId = 'F0-001'; accessible = $false }
    Assert-Quasar ($missing.Status -eq 404) 'Expected unknown endpoint 404.'
    $invalid = Invoke-QuasarRequest '/api/v1/routes/compute' -Method POST -Payload @{
      fromNodeId = 'F0-012@0'; toTargetId = 'F0-001' }
    Assert-Quasar ($invalid.Status -eq 400) 'Expected missing Boolean 400.'

    $overview = Invoke-QuasarRequest '/api/v1/campus/overview'
    Assert-Quasar ($overview.Status -eq 200) 'Overview failed.'
    Assert-Quasar ($overview.Body.roomCount -eq 160 -and $overview.Body.floorCount -eq 7) 'Campus counts differ.'
    $overview.Body | Select-Object roomCount, floorCount
    Write-Host 'Live API checks passed.'
  } finally {
    $client.Dispose()
  }
}
```

## Interpretation and browser check

For the unchanged imported source, expect 87.01 m, 29 graph nodes, 44 expanded points and 10 steps for the benchmark. The cross-floor cases should show a stair and a lift respectively in their directions. The main entrance step-free case is expected to return 422; the ramp case uses traced accessible links. These are drawing-based expectations. A changed dataset can legitimately change the results.

An ETag match returns 304 with no body. A different validator returns 200. The revision is a content hash of the response, not a durable database revision counter. The route's navigation hash should match the graph revision when both reads see the same data. A changed graph causes the active frontend route to be cleared on a subsequent successful check, normally within the 30-second polling interval or on focus. No data change is induced by this procedure, so it cannot prove the changed-data branch.

In the API-mode frontend, generate the benchmark route and compare the instruction list and highlighted map path. Check a cross-floor route in both 3D and 2D views, then clear it. On the landing page compare the displayed floor and mapped-space counts with the overview response. If the overview is unavailable, the page displays a dash for the counts. Browser checks require a reachable running frontend.

A 503 health response indicates the backend database check failed. Connection errors indicate the service could not be reached. A 500 indicates an unhandled server failure. A 501 for an event target means event routing is unavailable. Record failures without including credentials. A successful API check cannot establish physical route accuracy or on-site accessibility. Human review remains necessary.

