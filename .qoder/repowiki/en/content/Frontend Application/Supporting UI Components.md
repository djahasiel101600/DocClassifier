# Supporting UI Components

<cite>
**Referenced Files in This Document**
- [Sidebar.tsx](file://src/components/Sidebar.tsx)
- [StatusIndicator.tsx](file://src/components/StatusIndicator.tsx)
- [QuickFindModal.tsx](file://src/components/QuickFindModal.tsx)
- [CoverThumbnail.tsx](file://src/components/CoverThumbnail.tsx)
- [ReviewLinePanel.tsx](file://src/components/ReviewLinePanel.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [AuditsView.tsx](file://src/components/AuditsView.tsx)
- [LocationsView.tsx](file://src/components/LocationsView.tsx)
- [CategoriesView.tsx](file://src/components/CategoriesView.tsx)
- [QrScannerView.tsx](file://src/components/QrScannerView.tsx)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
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
This document describes the supporting user interface components used across the application's binder registry, circulation desk, shelf audits, and classification workflows. It explains each component's purpose, props, events, styling approach, accessibility features, and how it integrates with shared types and API utilities. The goal is to help developers understand how to use, extend, and troubleshoot these components without diving into unrelated parts of the codebase.

## Project Structure
The supporting UI components live under `src/components`. They are small, focused React components that:
- Render navigation, status badges, search modals, thumbnails, OCR review panels, detail drawers, and view screens for audits, locations, categories, and QR scanning.
- Consume shared data types from `src/types.ts`.
- Call backend endpoints through `src/lib/api.ts`.
- Use helper formatting and date logic from `src/lib/imageUtils.ts`.

```mermaid
graph TB
Sidebar["Sidebar.tsx"] --> QuickFindModal["QuickFindModal.tsx"]
QuickFindModal --> CoverThumbnail["CoverThumbnail.tsx"]
QuickFindModal --> StatusIndicator["StatusIndicator.tsx"]
BinderDetailDrawer["BinderDetailDrawer.tsx"] --> CoverThumbnail
BinderDetailDrawer --> StatusIndicator
QrScannerView["QrScannerView.tsx"] --> CoverThumbnail
QrScannerView --> StatusIndicator
AuditsView["AuditsView.tsx"] --> CoverThumbnail
AuditsView --> ListControls["ListControls.tsx"]
LocationsView["LocationsView.tsx"] --> ListControls
CategoriesView["CategoriesView.tsx"] --> ListControls
ReviewLinePanel["ReviewLinePanel.tsx"] --> imageUtils["imageUtils.ts"]
LocationsView --> api["api.ts"]
CategoriesView --> api
AuditsView --> api
QrScannerView --> api
BinderDetailDrawer --> api
QuickFindModal --> api
```

**Diagram sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [AuditsView.tsx:1-496](file://src/components/AuditsView.tsx#L1-L496)
- [LocationsView.tsx:1-403](file://src/components/LocationsView.tsx#L1-L403)
- [CategoriesView.tsx:1-248](file://src/components/CategoriesView.tsx#L1-L248)
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)

**Section sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [AuditsView.tsx:1-496](file://src/components/AuditsView.tsx#L1-L496)
- [LocationsView.tsx:1-403](file://src/components/LocationsView.tsx#L1-L403)
- [CategoriesView.tsx:1-248](file://src/components/CategoriesView.tsx#L1-L248)
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)

## Core Components
This section summarizes the key supporting components and their responsibilities.

- Sidebar: Primary navigation with grouped sections, active state, counts, alerts, and mobile overlay behavior.
- StatusIndicator: Compact badge showing binder availability, borrowing, relocation, missing, or overdue states.
- QuickFindModal: Global search modal that queries binders and shows cover thumbnails, identifiers, location labels, and status.
- CoverThumbnail: Image fallback component for cover images with graceful error handling.
- ReviewLinePanel: OCR evidence panel showing raw lines, confidence scores, field mapping, and optional box overlays.
- BinderDetailDrawer: Full inspector drawer for editing metadata, running circulation actions, printing labels, and viewing history.
- AuditsView: Shelf audit creation, token verification, item marking, and completion workflow.
- LocationsView: Cabinet and shelf management with capacity bars and per-shelf binder lists.
- CategoriesView: Classification rules for auto-routing based on prefix and OCR keywords.
- QrScannerView: Desk scanner with camera support, manual lookup, and immediate circulation operations.
- ListControls: Reusable list controls including toolbar, sorting, filtering, and column-specific filters with full accessibility support.

**Section sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [AuditsView.tsx:1-496](file://src/components/AuditsView.tsx#L1-L496)
- [LocationsView.tsx:1-403](file://src/components/LocationsView.tsx#L1-L403)
- [CategoriesView.tsx:1-248](file://src/components/CategoriesView.tsx#L1-L248)
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)

## Architecture Overview
The supporting components follow a consistent pattern:
- Props define inputs such as data arrays, callbacks, and configuration flags.
- Events are passed down via callback props like `onSelectView`, `onClose`, `onUpdated`, `onRefresh`, and `onFilterByCategory`.
- Styling uses Tailwind utility classes for layout, color, typography, spacing, and responsive behavior.
- Accessibility includes ARIA labels, keyboard focus rings, semantic headings, and descriptive titles.
- Data flows through `api.ts` for CRUD and query operations, while `types.ts` defines shared shapes like `Binder`, `LocationItem`, `CategoryItem`, and `CirculationLog`.

```mermaid
sequenceDiagram
participant User as "User"
participant Modal as "QuickFindModal"
participant Api as "api.ts"
participant Thumbnail as "CoverThumbnail"
participant Status as "StatusIndicator"
User->>Modal : Open modal and type query
Modal->>Api : getBinders({ search })
Api-->>Modal : Binder[]
loop For each result
Modal->>Thumbnail : render cover thumbnail
Modal->>Status : render status badge
end
User->>Modal : Click result
Modal-->>User : onSelectBinder(binder) and onClose()
```

**Diagram sources**
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [api.ts](file://src/lib/api.ts)

## Detailed Component Analysis

### Sidebar Navigation
Purpose:
- Provides grouped navigation entries for binders, batch OCR, training, QR scanner, locations, categories, circulation, overdue items, audits, labels, and reports.
- Displays counts and alert indicators for overdue items.
- Supports desktop inline rendering and mobile overlay with close behavior.

Props:
- `activeView`: Current selected navigation section.
- `onSelectView(view)`: Callback to change the active view.
- `totalBinders`, `overdueCount`, `borrowedCount`: Numeric counts shown in nav items.
- `mobileOpen`: Controls mobile overlay visibility.
- `onCloseMobile()`: Closes the mobile overlay.

Events:
- `onSelectView` triggers when a nav item is clicked.
- `onCloseMobile` closes the mobile sidebar.

Styling:
- Fixed width sidebar with light background and border.
- Active items have white background, shadow, and orange icon highlight.
- Mobile overlay uses fixed positioning with backdrop and z-index layering.

Accessibility:
- Uses `aria-label` for close button and primary navigation region.
- Focus-visible ring styles for keyboard users.
- Semantic `<nav>` element with label.

```mermaid
flowchart TD
Start(["Render Sidebar"]) --> Groups["Render Nav Groups"]
Groups --> Items["Render Nav Items"]
Items --> ActiveCheck{"Active View?"}
ActiveCheck --> |Yes| ActiveStyle["Apply Active Styles"]
ActiveCheck --> |No| DefaultStyle["Apply Default Styles"]
Items --> CountBadge{"Has Count?"}
CountBadge --> |Yes| ShowCount["Show Count Badge"]
CountBadge --> |No| NoCount["Hide Badge"]
Items --> AlertCheck{"Alert Flag?"}
AlertCheck --> |Yes| AlertStyle["Red Alert Text"]
AlertCheck --> |No| NormalText["Normal Text"]
Items --> End(["End"])
```

**Diagram sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)

**Section sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)

### Status Indicator for Binder States
Purpose:
- Renders compact status badges for available, borrowed, relocated, missing, and overdue states.
- Optionally appends borrower name when present.

Props:
- `status`: Binder status value.
- `dueDate`: Optional due date string.
- `borrower`: Optional current borrower name.

Events:
- None; purely presentational.

Styling:
- Color-coded text and icons for each state.
- Overdue state uses red warning style.

Accessibility:
- Uses semantic spans with concise text.
- Icons are decorative and paired with readable text.

**Section sources**
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [imageUtils.ts](file://src/lib/imageUtils.ts)

### Quick Find Modal
Purpose:
- Provides global search across binders by title, code, QR token, date coverage, cabinet, or borrower.
- Shows results with cover thumbnails, identifiers, location labels, and status badges.

Props:
- `open`: Boolean controlling modal visibility.
- `onClose()`: Closes the modal.
- `onSelectBinder(binder)`: Selects a binder and closes the modal.

Events:
- Debounced search calls `api.getBinders({ search })`.
- Result click triggers selection and closure.

Styling:
- Fixed overlay with backdrop blur effect.
- Search input with placeholder and close button.
- Scrollable results list with hover states.

Accessibility:
- Close button has `aria-label`.
- ESC hint displayed in footer.
- Focus moves to input when modal opens.

```mermaid
sequenceDiagram
participant User as "User"
participant Modal as "QuickFindModal"
participant Api as "api.ts"
participant Thumbnail as "CoverThumbnail"
participant Status as "StatusIndicator"
User->>Modal : Type query
Modal->>Api : getBinders({ search })
Api-->>Modal : Binder[]
loop Render Results
Modal->>Thumbnail : src, alt
Modal->>Status : status, dueDate, borrower
end
User->>Modal : Click result
Modal-->>User : onSelectBinder(binder), onClose()
```

**Diagram sources**
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [api.ts](file://src/lib/api.ts)

**Section sources**
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)

### Cover Thumbnail Display
Purpose:
- Displays a cover image with a fallback placeholder when the image is missing or fails to load.

Props:
- `src`: Image URL or null/undefined.
- `alt`: Alt text for accessibility and fallback title.
- `className`: Optional custom class for sizing and layout.

Events:
- On error, switches to placeholder state.

Styling:
- Rounded bordered container with neutral background.
- Image uses object-cover and shrink behavior.

Accessibility:
- Fallback div uses `title` attribute.
- Image includes `alt` text.

**Section sources**
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)

### Review Line Panel for OCR Correction
Purpose:
- Shows raw OCR lines, confidence scores, field mapping, and optional bounding box overlays.
- Highlights lines and fields interactively to aid correction.

Props:
- `item`: Batch staged item containing lines, reasons, evidence, and engine info.

Events:
- Hover/focus interactions toggle active line and field highlighting.

Styling:
- Header with scan icon and line count.
- Amber banner for review reasons.
- Grid layout with image preview and line list.
- Confidence score badges with color tones.

Accessibility:
- Section labeled "What the engine read".
- Buttons include focus rings and aria labels for scores.
- Titles show text and percentage confidence.

```mermaid
flowchart TD
Start(["Render ReviewLinePanel"]) --> HasLines{"Has Lines or Reasons?"}
HasLines --> |No| Hide["Return null"]
HasLines --> |Yes| Header["Render Header with Engine Info"]
Header --> Reasons{"Has Review Reasons?"}
Reasons --> |Yes| Banner["Show Amber Banner"]
Reasons --> |No| SkipBanner["Skip Banner"]
Banner --> Grid["Grid Layout: Preview + Lines"]
SkipBanner --> Grid
Grid --> Overlay{"Can Overlay Boxes?"}
Overlay --> |Yes| DrawBoxes["Draw Absolute Boxes"]
Overlay --> |No| Hint["Show Rotation Hint"]
DrawBoxes --> List["Render Line List with Scores"]
Hint --> List
List --> Fields{"Has Evidence Fields?"}
Fields --> |Yes| FieldButtons["Render Field Buttons"]
Fields --> |No| End(["End"])
FieldButtons --> End
```

**Diagram sources**
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)

**Section sources**
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)

### Binder Detail Drawer for Editing
Purpose:
- Inspector drawer for a single binder with metadata editing, circulation operations, label printing, and history timeline.

Props:
- `binderId`: Binder identifier to load.
- `locations`: Available locations for return/relocate selects.
- `categories`: Available categories for classification.
- `onClose()`: Closes the drawer.
- `onUpdated()`: Refreshes parent data after changes.
- `onPrintSingleLabel(binder)`: Prints a single QR label.

Events:
- Save metadata updates binder record.
- Circulate actions (borrow, return, relocate, mark missing) update logs and status.
- Delete binder with confirmation flow.

Styling:
- Right-side fixed drawer with header, scrollable content, and danger zone.
- Action panels for borrow/return/relocate with form fields and confirm buttons.
- Metadata editor with dynamic schema fields.

Accessibility:
- Close button has `aria-label`.
- Inputs have labels and focus rings.
- Confirm delete requires explicit action.

```mermaid
sequenceDiagram
participant User as "User"
participant Drawer as "BinderDetailDrawer"
participant Api as "api.ts"
participant Thumbnail as "CoverThumbnail"
participant Status as "StatusIndicator"
User->>Drawer : Open binder detail
Drawer->>Api : getBinderById(id)
Api-->>Drawer : { binder, logs }
Drawer->>Thumbnail : render cover
Drawer->>Status : render status
User->>Drawer : Submit metadata or circulation action
Drawer->>Api : updateBinder / circulateBinder
Api-->>Drawer : Success
Drawer-->>User : onUpdated()
```

**Diagram sources**
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [api.ts](file://src/lib/api.ts)

**Section sources**
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)

### List Controls Component
Purpose:
- Provides reusable list controls including search toolbar, sorting, filtering, and column-specific filters with comprehensive accessibility support.

Props:
- `query`: Current search query string.
- `onQueryChange(value)`: Handler for search input changes.
- `placeholder`: Custom placeholder text for search input.
- `ariaLabel`: Accessible label for the search input.
- `inputWidthClass`: Custom width classes for the search input.
- `shown`: Number of currently visible items.
- `total`: Total number of items.
- `isFiltered`: Boolean indicating if filters are active.
- `onClearFilters()`: Handler to clear all filters.
- `children`: Additional filter controls to display in the toolbar.

Events:
- Search input changes trigger `onQueryChange`.
- Clear filters button triggers `onClearFilters`.

Styling:
- Responsive flex layout with wrap behavior.
- Consistent input styling with focus rings and search icon.
- Mobile-friendly sizing and spacing.

Accessibility:
- Proper label associations using `useId()` hooks for form inputs.
- Consistent naming conventions for form inputs.
- Improved focus management throughout the component.
- Filter popover system with proper focus restoration.
- Search inputs with consistent styling and mobile-friendly behaviors.

```mermaid
flowchart TD
Toolbar["ListToolbar"] --> SearchInput["Search Input"]
SearchInput --> ClearButton["Clear Button"]
Toolbar --> Children["Additional Filters"]
Toolbar --> Stats["Showing X of Y"]
Toolbar --> ClearAll["Clear Filters Button"]
SortSelect["SortSelect"] --> Label["Label with htmlFor"]
SortSelect --> Select["Select with id"]
SortSelect --> Toggle["Direction Toggle"]
FilterPopover["FilterPopover"] --> Trigger["Trigger Button"]
FilterPopover --> Panel["Dialog Panel"]
Panel --> Content["Filter Content"]
```

**Diagram sources**
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)

**Section sources**
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)

### Audits View for Shelf Audits
Purpose:
- Create shelf audits, verify binder tokens, mark items present or missing, and finalize audits.

Props:
- `locations`: Available shelves for targeting audits.
- `onRefresh()`: Refreshes parent data after completion.

Events:
- Create audit form submits to create checklist.
- Token verification updates audit items.
- Mark item actions update status.
- Finalize completes audit and refreshes list.

Styling:
- Two-column layout: left panel for audit list and creation form; right panel for active audit details.
- Status badges for completed vs in-progress.
- Error banners for failures.

Accessibility:
- Form fields have labels.
- Buttons have clear text and disabled states.
- Empty states provide guidance.

**Section sources**
- [AuditsView.tsx:1-496](file://src/components/AuditsView.tsx#L1-L496)

### Locations View for Cabinet Management
Purpose:
- Manage cabinets and shelves, view capacity utilization, and inspect binders on a selected shelf.

Props:
- `locations`: Array of location items.
- `binders`: Array of binders to filter by location.
- `onSelectBinder(binder)`: Opens binder detail.
- `onRefresh()`: Refreshes locations and binders.

Events:
- Add new cabinet/shelf form creates location.
- Delete shelf removes location and clears selection if needed.
- Shelf selection filters binders list.

Styling:
- Grouped cards by cabinet with shelf rows.
- Capacity progress bar with threshold coloring.
- Right column shows shelf contents and add form.

Accessibility:
- Delete buttons have `aria-label`.
- Inputs have labels and required attributes.
- Empty states guide user interaction.

**Section sources**
- [LocationsView.tsx:1-403](file://src/components/LocationsView.tsx#L1-L403)

### Categories View for Classification Rules
Purpose:
- Manage document categories and OCR auto-routing rules based on code prefixes and keywords.

Props:
- `categories`: Array of category items.
- `onFilterByCategory(categoryId)`: Filters binders by category.
- `onRefresh()`: Refreshes categories.

Events:
- Create category rule saves prefix, name, keywords, and description.
- Delete category removes rule and refreshes list.
- Category name and binder count links trigger filtering.

Styling:
- Left panel lists categories with metadata and binder counts.
- Right panel provides create form with validation.
- Error banners display creation/deletion errors.

Accessibility:
- Delete buttons have `aria-label`.
- Inputs have labels and required attributes.
- Placeholder examples guide keyword entry.

**Section sources**
- [CategoriesView.tsx:1-248](file://src/components/CategoriesView.tsx#L1-L248)

### QR Scanner View for Desk Scanning
Purpose:
- Desk scanner for binder QR codes with camera support, manual lookup, and immediate circulation operations.

Props:
- `locations`: Available shelves for return/relocate selects.
- `onRefresh()`: Refreshes parent data after actions.

Events:
- Start/stop camera scans using jsQR.
- Manual lookup resolves binder by ID or QR token.
- Borrow/return/relocate actions update circulation logs and status.

Styling:
- Left column: scanner viewport, manual input, sample tokens.
- Right column: resolved binder card, action panels, recent movements.
- Error and success banners for feedback.

Accessibility:
- Camera controls have descriptive labels.
- Inputs have labels and focus rings.
- Disabled states prevent invalid submissions.

```mermaid
sequenceDiagram
participant User as "User"
participant Scanner as "QrScannerView"
participant Api as "api.ts"
participant Thumbnail as "CoverThumbnail"
participant Status as "StatusIndicator"
User->>Scanner : Start camera or enter code
Scanner->>Api : getBinderByQr(token)
Api-->>Scanner : { binder, logs }
Scanner->>Thumbnail : render cover
Scanner->>Status : render status
User->>Scanner : Submit borrow/return/relocate
Scanner->>Api : circulateBinder(action, payload)
Api-->>Scanner : Success
Scanner-->>User : onRefresh(), action banner
```

**Diagram sources**
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)
- [CoverThumbnail.tsx:1-34](file://src/components/CoverThumbnail.tsx#L1-L34)
- [StatusIndicator.tsx:1-54](file://src/components/StatusIndicator.tsx#L1-L54)
- [api.ts](file://src/lib/api.ts)

**Section sources**
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)

## Dependency Analysis
Components depend on:
- Shared types from `src/types.ts` for data contracts.
- API client from `src/lib/api.ts` for all backend interactions.
- Utilities from `src/lib/imageUtils.ts` for date formatting and overdue checks.

```mermaid
graph LR
Types["types.ts"] --> Components["UI Components"]
Api["api.ts"] --> Components
Utils["imageUtils.ts"] --> Components
Components --> Components
```

**Diagram sources**
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)

**Section sources**
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)

## Performance Considerations
- Debounced search in QuickFindModal reduces unnecessary API calls.
- CoverThumbnail avoids re-renders by switching to placeholder state on error.
- ReviewLinePanel computes highlighted sets with `useMemo` to minimize recalculations.
- QrScannerView cancels animation frames and stops media tracks on cleanup to prevent leaks.
- StatusIndicator performs simple conditional rendering with minimal overhead.
- ListControls uses `useId()` hooks for stable IDs and efficient DOM references.
- Filter popovers in ListControls manage focus restoration and event listeners properly.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Camera unavailable in QrScannerView: Check browser permissions and HTTPS context; error message is displayed in camera error banner.
- Binder not found in QuickFindModal or QrScannerView: Ensure token or ID exists; error messages indicate lookup failure.
- OCR boxes misaligned in ReviewLinePanel: Box overlays require non-rotated pages and valid dimensions; otherwise, text-only mode is used.
- Metadata save failures in BinderDetailDrawer: Validate required fields and network connectivity; error banners show server responses.
- Audit token verification failures in AuditsView: Verify token matches a shelved binder; error messages clarify recognition issues.
- List controls accessibility issues: Ensure proper label associations with `useId()` hooks and consistent naming conventions for form inputs.
- Filter popover focus problems: Verify focus restoration when closing popovers and proper event listener cleanup.

**Section sources**
- [QrScannerView.tsx:1-417](file://src/components/QrScannerView.tsx#L1-L417)
- [QuickFindModal.tsx:1-169](file://src/components/QuickFindModal.tsx#L1-L169)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [AuditsView.tsx:1-496](file://src/components/AuditsView.tsx#L1-L496)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)

## Conclusion
These supporting UI components provide a cohesive set of tools for navigation, search, OCR review, binder inspection, shelf audits, location management, classification rules, desk scanning, and list controls. They share consistent patterns for props, events, styling, and accessibility, making them easy to integrate and extend. When building new features, reuse these components and follow their established conventions for consistency and reliability. The ListControls component now provides comprehensive accessibility support with proper label associations, consistent naming conventions, improved focus management, and mobile-friendly behaviors.

[No sources needed since this section summarizes without analyzing specific files]