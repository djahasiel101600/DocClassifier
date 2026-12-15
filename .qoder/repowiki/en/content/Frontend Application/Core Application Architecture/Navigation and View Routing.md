# Navigation and View Routing

<cite>
**Referenced Files in This Document**
- [App.tsx](file://src/App.tsx)
- [Sidebar.tsx](file://src/components/Sidebar.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [QrScannerView.tsx](file://src/components/QrScannerView.tsx)
- [QrLabelsView.tsx](file://src/components/QrLabelsView.tsx)
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [types.ts](file://src/types.ts)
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
This document explains the navigation and view routing system used by the application. It focuses on how a single typed navigation section drives the entire UI, how consistent labels are rendered across views, and how state flows between the sidebar, top bar, and individual feature views. The documentation also covers mobile menu behavior, responsive layout patterns, conditional rendering logic, cross-view communication, and the primary navigation flow between the binder registry, batch scanning, QR operations, and administrative views.

## Project Structure
The navigation system is centered around a root application component that owns the active view, shared data, and global actions. A dedicated sidebar component defines the navigation structure using a strongly typed navigation section union. Feature views are conditionally rendered based on the active view, while shared state such as binders, locations, categories, and selection seeds is lifted to the root for cross-view coordination.

```mermaid
graph TB
App["App.tsx<br/>Root router & shared state"] --> Sidebar["Sidebar.tsx<br/>NavSection definition & menu"]
App --> BinderRegistry["BinderRegistryView.tsx"]
App --> BatchScanner["BatchScannerView.tsx"]
App --> QrScanner["QrScannerView.tsx"]
App --> QrLabels["QrLabelsView.tsx"]
App --> Circulation["CirculationView.tsx"]
App --> QuickFind["QuickFindModal (imported)"]
App --> DetailDrawer["BinderDetailDrawer (imported)"]
```

**Diagram sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [Sidebar.tsx:16-89](file://src/components/Sidebar.tsx#L16-L89)

**Section sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [Sidebar.tsx:16-89](file://src/components/Sidebar.tsx#L16-L89)

## Core Components
- NavSection type: A TypeScript union that enumerates every supported route/view identifier. It is the single source of truth for navigation keys.
- VIEW_TITLES mapping: A record from NavSection to user-facing titles used consistently in the top breadcrumb.
- Sidebar: Renders grouped navigation items, highlights the active view, and handles both desktop and mobile presentation.
- Root App: Holds activeView, reference data, filters, modals, and renders the appropriate view based on activeView.

Key responsibilities:
- NavSection ensures type-safe navigation keys across the app.
- VIEW_TITLES centralizes display names so breadcrumbs and headers remain consistent.
- Sidebar exposes onSelectView to update the active view and closes the mobile drawer after selection.
- App coordinates data loading, filtering, and cross-view actions like opening label printing or inspecting a binder.

**Section sources**
- [Sidebar.tsx:16-89](file://src/components/Sidebar.tsx#L16-L89)
- [App.tsx:20-35](file://src/App.tsx#L20-L35)
- [App.tsx:150-162](file://src/App.tsx#L150-L162)
- [App.tsx:164-207](file://src/App.tsx#L164-L207)

## Architecture Overview
The application uses a simple but effective centralized routing pattern:
- Active view state lives in the root component.
- Sidebar emits navigation events via onSelectView.
- Top bar displays the current title using VIEW_TITLES.
- Conditional rendering selects the correct feature view.
- Shared data and callbacks enable cross-view communication without prop drilling deep into each view.

```mermaid
sequenceDiagram
participant User as "User"
participant Sidebar as "Sidebar.tsx"
participant App as "App.tsx"
participant View as "Active View"
User->>Sidebar : Click navigation item
Sidebar->>App : onSelectView(viewId)
App->>App : setActiveView(viewId)
App->>App : Update VIEW_TITLES breadcrumb
App->>View : Render matching view with props
View-->>App : Emit cross-view actions (e.g., open labels)
App->>App : Update shared state / navigate
```

**Diagram sources**
- [Sidebar.tsx:86-89](file://src/components/Sidebar.tsx#L86-L89)
- [App.tsx:151-162](file://src/App.tsx#L151-L162)
- [App.tsx:164-207](file://src/App.tsx#L164-L207)
- [App.tsx:218-304](file://src/App.tsx#L218-L304)

## Detailed Component Analysis

### NavSection and Navigation Model
NavSection is a union of string literals representing all supported views. It is imported by the root application and used to type the active view state and the VIEW_TITLES map. This design guarantees that only valid routes can be selected programmatically or through the sidebar.

```mermaid
classDiagram
class NavSection {
+binders
+batch-scanner
+ocr-training
+qr-scanner
+locations
+categories
+circulation
+overdue
+audits
+labels
+reports
}
class SidebarProps {
+activeView : NavSection
+onSelectView(view : NavSection) void
+totalBinders : number
+overdueCount : number
+borrowedCount : number
+mobileOpen : boolean
+onCloseMobile() void
}
class App {
+activeView : NavSection
+VIEW_TITLES : Record~NavSection,string~
+setActiveView(view : NavSection) void
}
SidebarProps --> NavSection : "uses"
App --> NavSection : "types activeView"
```

**Diagram sources**
- [Sidebar.tsx:16-37](file://src/components/Sidebar.tsx#L16-L37)
- [App.tsx:20-35](file://src/App.tsx#L20-L35)

**Section sources**
- [Sidebar.tsx:16-37](file://src/components/Sidebar.tsx#L16-L37)
- [App.tsx:20-35](file://src/App.tsx#L20-L35)

### VIEW_TITLES Mapping System
VIEW_TITLES maps each NavSection to a human-readable title. The root component reads this map to render the breadcrumb header. Centralizing titles avoids duplication and keeps labels consistent across the interface.

```mermaid
flowchart TD
Start(["Active view changes"]) --> Lookup["Lookup title in VIEW_TITLES"]
Lookup --> Render["Render breadcrumb title"]
Render --> End(["Header updated"])
```

**Diagram sources**
- [App.tsx:20-32](file://src/App.tsx#L20-L32)
- [App.tsx:176-182](file://src/App.tsx#L176-L182)

**Section sources**
- [App.tsx:20-32](file://src/App.tsx#L20-L32)
- [App.tsx:176-182](file://src/App.tsx#L176-L182)

### Sidebar Integration and Mobile Menu Handling
The sidebar groups navigation items under logical headings and renders icons, labels, and optional counts. It highlights the active item and calls onSelectView when clicked. On small screens, the sidebar is hidden and shown as an overlay; selecting an item closes the overlay automatically.

```mermaid
flowchart TD
Open(["Mobile menu button clicked"]) --> ShowOverlay["Show sidebar overlay"]
ShowOverlay --> SelectItem["User selects nav item"]
SelectItem --> CallOnSelect["Call onSelectView(id)"]
CallOnSelect --> CloseOverlay["Call onCloseMobile()"]
CloseOverlay --> UpdateView["Root sets activeView"]
```

**Diagram sources**
- [Sidebar.tsx:86-89](file://src/components/Sidebar.tsx#L86-L89)
- [Sidebar.tsx:173-187](file://src/components/Sidebar.tsx#L173-L187)
- [App.tsx:151-162](file://src/App.tsx#L151-L162)

**Section sources**
- [Sidebar.tsx:48-89](file://src/components/Sidebar.tsx#L48-L89)
- [Sidebar.tsx:173-187](file://src/components/Sidebar.tsx#L173-L187)
- [App.tsx:151-162](file://src/App.tsx#L151-L162)

### Responsive Navigation Patterns
- Desktop: Sidebar is always visible as a fixed aside.
- Mobile: Sidebar is hidden and appears as a full-screen overlay triggered by a top bar menu button.
- Breadcrumb: Displays “Registry” prefix and the current view title from VIEW_TITLES.
- Primary CTA: A “New Batch Scan” button in the top bar navigates directly to the batch scanner.

These behaviors ensure consistent navigation across devices while keeping the most common action accessible from anywhere.

**Section sources**
- [App.tsx:164-207](file://src/App.tsx#L164-L207)
- [Sidebar.tsx:173-187](file://src/components/Sidebar.tsx#L173-L187)

### Conditional Rendering Logic for Views
The root component renders each view behind a guard checking activeView. Each view receives necessary props and callbacks. Cross-view actions include:
- Opening the binder detail drawer.
- Starting batch scanning.
- Printing labels for selected binders.
- Refreshing shared data after mutations.

```mermaid
flowchart TD
Check["Check activeView"] --> Binders{"Is 'binders'?"}
Binders --> |Yes| RenderBinders["Render BinderRegistryView"]
Binders --> |No| Batch{"Is 'batch-scanner'?"}
Batch --> |Yes| RenderBatch["Render BatchScannerView"]
Batch --> |No| Qr{"Is 'qr-scanner'?"}
Qr --> |Yes| RenderQr["Render QrScannerView"]
Qr --> |No| Labels{"Is 'labels'?"}
Labels --> |Yes| RenderLabels["Render QrLabelsView"]
Labels --> |No| Other["Render other views..."]
```

**Diagram sources**
- [App.tsx:218-304](file://src/App.tsx#L218-L304)

**Section sources**
- [App.tsx:218-304](file://src/App.tsx#L218-L304)

### View-Specific State Management
- Registry filters: search, status, category, cabinet, sort column, and direction are held in the root and passed down to the registry view. Debounced reloads avoid excessive API calls.
- Modals and drawers: quick find modal and binder detail drawer are controlled by root state and receive callbacks to select binders or print labels.
- Label seed IDs: When printing labels, the root stores selected binder IDs and navigates to the labels view.

This approach keeps related state close to where it is consumed while avoiding deep prop chains.

**Section sources**
- [App.tsx:38-57](file://src/App.tsx#L38-L57)
- [App.tsx:75-99](file://src/App.tsx#L75-L99)
- [App.tsx:144-147](file://src/App.tsx#L144-L147)

### Cross-View Communication Patterns
- From BinderRegistryView to root: onSelectBinder triggers the detail drawer; onStartBatchScan navigates to batch scanning; onPrintSelectedLabels sets label seed IDs and navigates to labels.
- From BatchScannerView to root: onBatchCommitted refreshes data and optionally opens labels for newly created binders.
- From QrScannerView to root: onRefresh triggers a full data refresh after circulation actions.
- From CirculationView to root: onRefresh updates lists after quick returns.

Callbacks provide a clean contract between views and the root router without tightly coupling components.

**Section sources**
- [App.tsx:218-304](file://src/App.tsx#L218-L304)
- [BinderRegistryView.tsx:20-40](file://src/components/BinderRegistryView.tsx#L20-L40)
- [BatchScannerView.tsx:38-42](file://src/components/BatchScannerView.tsx#L38-L42)
- [QrScannerView.tsx:20-23](file://src/components/QrScannerView.tsx#L20-L23)
- [CirculationView.tsx:8-13](file://src/components/CirculationView.tsx#L8-L13)

### Navigation Flow Between Key Features

#### Binder Registry to Batch Scanning
Users start batch scanning from the registry toolbar or the top bar. The registry passes a callback to navigate to the batch scanner.

```mermaid
sequenceDiagram
participant Registry as "BinderRegistryView"
participant App as "App"
participant Batch as "BatchScannerView"
Registry->>App : onStartBatchScan()
App->>App : setActiveView('batch-scanner')
App->>Batch : Render with locations & categories
```

**Diagram sources**
- [App.tsx:200-205](file://src/App.tsx#L200-L205)
- [App.tsx:236-238](file://src/App.tsx#L236-L238)
- [BinderRegistryView.tsx:232-248](file://src/components/BinderRegistryView.tsx#L232-L248)

**Section sources**
- [App.tsx:200-205](file://src/App.tsx#L200-L205)
- [App.tsx:236-238](file://src/App.tsx#L236-L238)
- [BinderRegistryView.tsx:232-248](file://src/components/BinderRegistryView.tsx#L232-L248)

#### Batch Scanning to Label Printing
After committing a batch, the root refreshes data and can open the labels view with pre-selected binder IDs.

```mermaid
sequenceDiagram
participant Batch as "BatchScannerView"
participant App as "App"
participant Labels as "QrLabelsView"
Batch->>App : onBatchCommitted(created, openLabels)
App->>App : refreshAll()
App->>App : setLabelSeedIds(created.map(c => c.id))
App->>App : setActiveView('labels')
App->>Labels : Render with initialSelectedIds
```

**Diagram sources**
- [App.tsx:242-254](file://src/App.tsx#L242-L254)
- [App.tsx:295-301](file://src/App.tsx#L295-L301)

**Section sources**
- [App.tsx:242-254](file://src/App.tsx#L242-L254)
- [App.tsx:295-301](file://src/App.tsx#L295-L301)

#### QR Desk Scanner Operations
The QR scanner resolves a binder by token, shows recent movement logs, and supports borrowing, returning, and relocating. Actions call the API and trigger a refresh.

```mermaid
sequenceDiagram
participant User as "User"
participant Qr as "QrScannerView"
participant Api as "API Layer"
participant App as "App"
User->>Qr : Scan or enter token
Qr->>Api : getBinderByQr(token)
Api-->>Qr : Binder + logs
User->>Qr : Execute borrow/return/relocate
Qr->>Api : circulateBinder(...)
Qr->>App : onRefresh()
App->>App : loadReferenceData() + loadFilteredBinders()
```

**Diagram sources**
- [QrScannerView.tsx:66-84](file://src/components/QrScannerView.tsx#L66-L84)
- [QrScannerView.tsx:132-164](file://src/components/QrScannerView.tsx#L132-L164)
- [App.tsx:59-99](file://src/App.tsx#L59-L99)

**Section sources**
- [QrScannerView.tsx:66-84](file://src/components/QrScannerView.tsx#L66-L84)
- [QrScannerView.tsx:132-164](file://src/components/QrScannerView.tsx#L132-L164)
- [App.tsx:59-99](file://src/App.tsx#L59-L99)

#### Administrative Views: Locations, Categories, Circulation, Audits, Reports
Administrative features are rendered conditionally and share the same navigation model. They receive shared data and callbacks to refresh or filter the registry.

```mermaid
flowchart TD
AdminStart(["Admin navigation selected"]) --> Locations{"Locations?"}
Locations --> |Yes| RenderLoc["Render LocationsView"]
Locations --> |No| Categories{"Categories?"}
Categories --> |Yes| RenderCat["Render CategoriesView"]
Categories --> |No| Circ{"Circulation or Overdue?"}
Circ --> |Yes| RenderCirc["Render CirculationView(mode)"]
Circ --> |No| Audits{"Audits?"}
Audits --> |Yes| RenderAudits["Render AuditsView"]
Audits --> |No| Reports{"Reports?"}
Reports --> |Yes| RenderReports["Render ReportsView"]
Reports --> |No| End(["No admin view matched"])
```

**Diagram sources**
- [App.tsx:262-303](file://src/App.tsx#L262-L303)

**Section sources**
- [App.tsx:262-303](file://src/App.tsx#L262-L303)

## Dependency Analysis
The navigation system depends on:
- types.ts for domain models such as Binder, LocationItem, CategoryItem, and related structures.
- Sidebar.tsx for NavSection and menu rendering.
- App.tsx for routing, shared state, and conditional rendering.
- Feature views for specific workflows and cross-view callbacks.

```mermaid
graph LR
Types["types.ts"] --> App["App.tsx"]
Types --> Sidebar["Sidebar.tsx"]
Types --> Views["Feature Views"]
Sidebar --> App
App --> Views
```

**Diagram sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)

## Performance Considerations
- Debounced filtering: The registry delays filtered loads to reduce network requests during typing.
- Memoized counts: Borrowed and overdue counts are computed efficiently using useMemo.
- Conditional rendering: Only the active view is mounted, minimizing unnecessary work.
- Data coalescing: Reference data and filtered binders are loaded together to reduce round trips.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Navigation does not change: Ensure onSelectView is called and setActiveView receives a valid NavSection value.
- Title mismatch: Verify VIEW_TITLES contains the active view key.
- Mobile menu stuck open: Confirm onCloseMobile is invoked after selection or when closing the overlay.
- Batch scan to labels not opening: Check onBatchCommitted returns openLabels true and created has entries; verify label seed IDs are set before navigating.
- QR lookup errors: Inspect camera permissions and token format; confirm API responses contain binder and logs.

**Section sources**
- [App.tsx:151-162](file://src/App.tsx#L151-L162)
- [App.tsx:242-254](file://src/App.tsx#L242-L254)
- [QrScannerView.tsx:66-84](file://src/components/QrScannerView.tsx#L66-L84)

## Conclusion
The navigation and routing system relies on a single typed navigation union, a centralized title map, and a root component that manages active view state and shared data. The sidebar provides consistent navigation across devices, while feature views communicate through well-defined callbacks. This design yields clear separation of concerns, predictable routing, and scalable cross-view interactions suitable for complex operational workflows.

[No sources needed since this section summarizes without analyzing specific files]