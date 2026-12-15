# QR Labels View

<cite>
**Referenced Files in This Document**
- [QrLabelsView.tsx](file://src/components/QrLabelsView.tsx)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [QrCodeSvg.tsx](file://src/components/QrCodeSvg.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [index.css](file://src/index.css)
- [server.ts](file://server.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
The QR Labels View provides a focused workflow for producing printable QR label sheets and shelf-switch cards. It supports three primary workflows:

- Indexed binder labels: select cataloged binders and print one label per binder with its unique QR code.
- Pre-print blank stickers: reserve sequential sticker codes, preview them, and print blank stickers that can be peeled and applied to incoming covers.
- Shelf-switch cards: generate QR cards that switch the active cabinet and shelf when scanned by the overhead camera.

QR codes are generated client-side using a dedicated SVG component. The backend reserves sequential sticker codes and returns their identifiers so users can print batches ahead of intake. Print output is styled for clean PDF generation through the browser’s print dialog.

Filtering and sorting across lists now use consistent shared controls from the ListControls module, giving uniform search behavior, result counts, and clear-filter actions across indexed binders, unused sticker pools, and shelf locations.

## Project Structure
The QR Labels View is implemented as a React component that composes UI state, API calls, reusable list controls, and a QR rendering component. Printing relies on CSS media queries to hide controls and show only the label grid.

```mermaid
graph TB
subgraph "Frontend"
A["QrLabelsView.tsx"]
B["ListControls.tsx"]
C["QrCodeSvg.tsx"]
D["api.ts"]
E["types.ts"]
F["index.css"]
end
subgraph "Backend"
G["server.ts<br/>/api/stickers/reserved<br/>/api/stickers/reserve"]
end
A --> B
A --> C
A --> D
A --> E
A --> F
D --> G
```

**Diagram sources**
- [QrLabelsView.tsx:1-795](file://src/components/QrLabelsView.tsx#L1-L795)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [QrCodeSvg.tsx:1-57](file://src/components/QrCodeSvg.tsx#L1-L57)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)
- [index.css:52-71](file://src/index.css#L52-L71)

**Section sources**
- [QrLabelsView.tsx:1-795](file://src/components/QrLabelsView.tsx#L1-L795)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [QrCodeSvg.tsx:1-57](file://src/components/QrCodeSvg.tsx#L1-L57)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)
- [index.css:52-71](file://src/index.css#L52-L71)

## Core Components
- QrLabelsView: Orchestrates tab selection, binder and location selection, batch reservation, range printing, and print queue management. It also wires consistent filtering interfaces for each list.
- ListToolbar: Shared search input with placeholder text, visible result counts, and optional clear-filters action.
- QrCodeImage: Renders QR codes from string values into images using a client-side QR library.
- api: Provides typed methods for reserved sticker operations and other system endpoints.
- types: Defines data models such as Binder, LocationItem, and ReservedSticker used across the view.
- index.css: Contains print-only styles that ensure labels render cleanly in the browser’s print dialog.

Key responsibilities:
- Generate QR payloads like `FV:BND:<code>:<token>` for binders and `FV:SHELF:<locationId>` for shelf cards.
- Reserve sequential sticker codes via the backend and display them in a grid.
- Validate and print ranges of unused stickers.
- Hide non-printable UI during print and format label cards for consistent page breaks.
- Provide consistent filtering UX through ListToolbar for binders, locations, and the unused sticker pool.

**Section sources**
- [QrLabelsView.tsx:25-227](file://src/components/QrLabelsView.tsx#L25-L227)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [QrCodeSvg.tsx:10-56](file://src/components/QrCodeSvg.tsx#L10-L56)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:164-171](file://src/types.ts#L164-L171)
- [index.css:52-71](file://src/index.css#L52-L71)

## Architecture Overview
The QR Labels View integrates frontend state, client-side QR generation, backend sticker reservation, and shared list controls for consistent filtering.

```mermaid
sequenceDiagram
participant User as "User"
participant View as "QrLabelsView"
participant Toolbar as "ListToolbar"
participant Svg as "QrCodeImage"
participant Api as "api.ts"
participant Server as "server.ts"
User->>View : Select binders or locations
View->>Svg : Render QR for each item
Note over Svg : Generates image from value like "FV : BND : ...<br/>or FV : SHELF : ..."
User->>Toolbar : Type filter query
Toolbar-->>View : onQueryChange(value)
View->>View : Recompute visibleBinders / visibleLocations / poolView
User->>View : Reserve N blank stickers
View->>Api : reserveStickers(count)
Api->>Server : POST /api/stickers/reserve
Server-->>Api : {count, stickers}
Api-->>View : {count, stickers}
View->>View : Update pool, highlight new items
User->>View : Print sheet
View->>View : Set printQueued flag
View->>View : window.print() after brief delay
```

**Diagram sources**
- [QrLabelsView.tsx:188-227](file://src/components/QrLabelsView.tsx#L188-L227)
- [QrLabelsView.tsx:591-698](file://src/components/QrLabelsView.tsx#L591-L698)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [QrCodeSvg.tsx:13-33](file://src/components/QrCodeSvg.tsx#L13-L33)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [server.ts:1155-1195](file://server.ts#L1155-L1195)

## Detailed Component Analysis

### QrLabelsView
This component manages three tabs: indexed binders, pre-print blank stickers, and shelf-switch cards. It handles:

- Selection of binders and locations.
- Batch reservation of sequential sticker codes.
- Range-based printing from the unused pool.
- Controlled print queuing to ensure DOM repaint before invoking the print dialog.
- Visual feedback for newly reserved stickers and pool changes.
- Consistent filtering interfaces for each list using ListToolbar.

Key behaviors:
- Indexed Binders: renders a grid of selectable binders; prints one label per selected binder with QR payload `FV:BND:<binderCode>:<qrToken>`. Filtering uses ListToolbar bound to binderQuery and visibleBinders.
- Pre-Print Blank Stickers: reserves sequential codes, displays available count, allows loading all unused stickers, validates range inputs before printing, and filters the unused pool with ListToolbar.
- Shelf-Switch Cards: selects locations and prints cards with QR payload `FV:SHELF:<locationId>`. Filtering uses ListToolbar bound to locQuery and visibleLocations.

```mermaid
flowchart TD
Start(["Open QR Labels View"]) --> Tab{"Active Tab?"}
Tab --> |Indexed| FilterBinders["Use ListToolbar to filter binders"]
FilterBinders --> SelectBinders["Select Binders"]
SelectBinders --> PrintIndexed["Print Selected Binder Labels"]
Tab --> |Preprint| Reserve["Reserve Sequential Stickers"]
Reserve --> Pool["Load Unused Pool"]
Pool --> FilterPool["Use ListToolbar to filter unused pool"]
FilterPool --> Range{"Range Valid?"}
Range --> |Yes| PrintRange["Set Active Batch and Print"]
Range --> |No| ShowError["Show Validation Error"]
Tab --> |Shelf-Cards| FilterLocations["Use ListToolbar to filter shelves"]
FilterLocations --> SelectLocations["Select Locations"]
SelectLocations --> PrintCards["Print Shelf-Switch Cards"]
PrintIndexed --> End(["Done"])
PrintRange --> End
PrintCards --> End
```

**Diagram sources**
- [QrLabelsView.tsx:25-227](file://src/components/QrLabelsView.tsx#L25-L227)
- [QrLabelsView.tsx:282-336](file://src/components/QrLabelsView.tsx#L282-L336)
- [QrLabelsView.tsx:338-535](file://src/components/QrLabelsView.tsx#L338-L535)
- [QrLabelsView.tsx:537-588](file://src/components/QrLabelsView.tsx#L537-L588)
- [QrLabelsView.tsx:591-698](file://src/components/QrLabelsView.tsx#L591-L698)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)

**Section sources**
- [QrLabelsView.tsx:25-227](file://src/components/QrLabelsView.tsx#L25-L227)
- [QrLabelsView.tsx:282-336](file://src/components/QrLabelsView.tsx#L282-L336)
- [QrLabelsView.tsx:338-535](file://src/components/QrLabelsView.tsx#L338-L535)
- [QrLabelsView.tsx:537-588](file://src/components/QrLabelsView.tsx#L537-L588)
- [QrLabelsView.tsx:591-698](file://src/components/QrLabelsView.tsx#L591-L698)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)

### ListControls Integration
The view now uses ListToolbar for consistent filtering across all chooser grids. Each toolbar receives:

- A query string and setter.
- A placeholder describing searchable fields.
- Visible and total counts.
- An isFiltered flag and optional clear action.

This standardizes search UX, keeps result counts accurate, and ensures consistent styling between binder selection, unused sticker filtering, and shelf selection.

```mermaid
flowchart LR
A["QrLabelsView state"] --> B["visibleBinders"]
A --> C["poolView"]
A --> D["visibleLocations"]
B --> E["ListToolbar for binders"]
C --> F["ListToolbar for unused pool"]
D --> G["ListToolbar for locations"]
E --> H["Consistent search UX"]
F --> H
G --> H
```

**Diagram sources**
- [QrLabelsView.tsx:132-165](file://src/components/QrLabelsView.tsx#L132-L165)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)

**Section sources**
- [QrLabelsView.tsx:132-165](file://src/components/QrLabelsView.tsx#L132-L165)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)

### QrCodeImage
This component generates QR images from string values. It uses a client-side QR library to produce data URLs and renders them as images. It supports configurable size and error correction level.

Responsibilities:
- Convert string values (e.g., `FV:BND:...` or `FV:SHELF:...`) into QR images.
- Provide a placeholder while generating the QR code.
- Handle errors gracefully by clearing the data URL.

```mermaid
classDiagram
class QrCodeImage {
+string value
+number size
+string className
+render()
}
```

**Diagram sources**
- [QrCodeSvg.tsx:4-8](file://src/components/QrCodeSvg.tsx#L4-L8)
- [QrCodeSvg.tsx:10-56](file://src/components/QrCodeSvg.tsx#L10-L56)

**Section sources**
- [QrCodeSvg.tsx:1-57](file://src/components/QrCodeSvg.tsx#L1-L57)

### Backend Sticker Reservation
The backend exposes endpoints to list reserved stickers and reserve new sequential ones. It validates batch sizes, inserts records within a transaction, and returns created stickers.

Key endpoints:
- GET `/api/stickers/reserved`: returns counts and recent sticker rows.
- POST `/api/stickers/reserve`: validates count, creates sequential codes and tokens, and returns created stickers.

```mermaid
sequenceDiagram
participant Client as "QrLabelsView"
participant Api as "api.ts"
participant Server as "server.ts"
Client->>Api : reserveStickers(count)
Api->>Server : POST /api/stickers/reserve {count}
Server->>Server : Validate count (1..250)
Server->>Server : Transaction insert sequential codes/tokens
Server-->>Api : {count, stickers[]}
Api-->>Client : {count, stickers[]}
```

**Diagram sources**
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [server.ts:1155-1195](file://server.ts#L1155-L1195)

**Section sources**
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)

### Print Layout and Formatting
Print layout is controlled by CSS media queries that hide controls and reveal the label grid. Label cards avoid page breaks to keep each label intact.

Key styling:
- `.no-print` hides interactive controls during print.
- `.print-only-area` ensures the label grid is visible and spans full width.
- `.qr-label-card` prevents page breaks inside label cards.

```mermaid
flowchart TD
A["Screen Mode"] --> B["Hide Controls (.no-print)"]
A --> C["Show Grid (.print-only-area)"]
C --> D["Grid Columns Adjust for Print"]
D --> E["Label Cards Avoid Page Breaks"]
```

**Diagram sources**
- [index.css:52-71](file://src/index.css#L52-L71)

**Section sources**
- [index.css:52-71](file://src/index.css#L52-L71)

## Dependency Analysis
The QR Labels View depends on:
- Types for data contracts: Binder, LocationItem, ReservedSticker.
- API layer for sticker reservation and listing.
- Shared list controls for consistent filtering UX.
- QR rendering component for visual output.
- CSS for print formatting.

```mermaid
graph LR
Types["types.ts"] --> View["QrLabelsView.tsx"]
Api["api.ts"] --> View
ListControls["ListControls.tsx"] --> View
Svg["QrCodeSvg.tsx"] --> View
Css["index.css"] --> View
View --> Server["server.ts"]
```

**Diagram sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:164-171](file://src/types.ts#L164-L171)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [QrLabelsView.tsx:1-795](file://src/components/QrLabelsView.tsx#L1-L795)
- [QrCodeSvg.tsx:1-57](file://src/components/QrCodeSvg.tsx#L1-L57)
- [index.css:52-71](file://src/index.css#L52-L71)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)

**Section sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:164-171](file://src/types.ts#L164-L171)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [QrLabelsView.tsx:1-795](file://src/components/QrLabelsView.tsx#L1-L795)
- [QrCodeSvg.tsx:1-57](file://src/components/QrCodeSvg.tsx#L1-L57)
- [index.css:52-71](file://src/index.css#L52-L71)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)

## Performance Considerations
- QR generation is client-side and asynchronous; large batches may cause temporary UI placeholders until images resolve.
- Batch reservation uses server-side transactions to ensure atomic creation of sequential codes.
- Print queuing introduces a short delay to allow DOM updates before invoking the print dialog, reducing flicker.
- Range validation occurs locally to avoid unnecessary network calls.
- Filtering is computed in-memory using matchesSearch, keeping list interactions responsive without extra requests.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- No stickers available: reserve a batch first; the interface guides users to reserve sequential stickers before enabling range printing.
- Invalid range: ensure both start and end positions are whole numbers within the unused pool bounds.
- Reservation errors: check network connectivity and backend availability; the component surfaces error messages from the API.
- Print layout problems: verify that print styles are applied; controls should be hidden and label cards should not break across pages.
- Filters not updating results: confirm that the ListToolbar query is wired to the correct state setter and that the corresponding visible list memoization includes the query.

**Section sources**
- [QrLabelsView.tsx:150-186](file://src/components/QrLabelsView.tsx#L150-L186)
- [QrLabelsView.tsx:188-227](file://src/components/QrLabelsView.tsx#L188-L227)
- [QrLabelsView.tsx:429-451](file://src/components/QrLabelsView.tsx#L429-L451)
- [QrLabelsView.tsx:514-528](file://src/components/QrLabelsView.tsx#L514-L528)
- [QrLabelsView.tsx:349-358](file://src/components/QrLabelsView.tsx#L349-L358)
- [QrLabelsView.tsx:507-516](file://src/components/QrLabelsView.tsx#L507-L516)
- [QrLabelsView.tsx:639-648](file://src/components/QrLabelsView.tsx#L639-L648)
- [index.css:52-71](file://src/index.css#L52-L71)

## Conclusion
The QR Labels View delivers a streamlined process for generating and printing QR labels and shelf-switch cards. It combines client-side QR rendering with backend-managed sequential sticker reservation, offering robust validation, clear user feedback, and print-friendly layouts. Users can efficiently select binders, customize label content through predefined QR payloads, manage print queues, and filter lists consistently using shared ListControls. The unified filtering experience improves discoverability across binders, unused sticker pools, and shelf locations while preserving performance and accessibility.

[No sources needed since this section summarizes without analyzing specific files]