/**
 * OpenProject API Types
 * Based on OpenProject API v3 HAL+JSON responses
 */

export interface HalLink {
    href: string;
    title?: string;
    method?: string;
    allowedValues?: Status[];
}

export interface HalLinks {
    self: HalLink;
    [key: string]: HalLink | HalLink[];
}

export interface FormattedText {
    format: 'markdown' | 'textile' | 'plain';
    raw: string;
    html: string;
}

/**
 * OpenProject Project
 */
export interface Project {
    _type: 'Project';
    id: number;
    identifier: string;
    name: string;
    active: boolean;
    public: boolean;
    description?: FormattedText;
    _links: HalLinks;
}

/**
 * OpenProject Status
 */
export interface Status {
    _type: 'Status';
    id: number;
    name: string;
    isClosed: boolean;
    color: string;
    isDefault: boolean;
    isReadonly: boolean;
    defaultDoneRatio: number | null;
    position: number;
    _links: HalLinks;
}

/**
 * OpenProject User
 */
export interface User {
    _type: 'User';
    id: number;
    name: string;
    email?: string;
    avatar?: string;
    _links: HalLinks;
}

/**
 * OpenProject Work Package (Task)
 */
export interface WorkPackage {
    _type: 'WorkPackage';
    id: number;
    lockVersion: number;
    subject: string;
    description?: FormattedText;
    createdAt: string;
    updatedAt: string;
    _links: HalLinks;
    _embedded?: {
        project?: Project;
        status?: Status;
        assignee?: User;
        responsible?: User;
        author?: User;
        type?: WorkPackageType;
        priority?: Priority;
    };
}

/**
 * Work Package Type
 */
export interface WorkPackageType {
    _type: 'Type';
    id: number;
    name: string;
    color: string;
    position: number;
    isDefault: boolean;
    isMilestone: boolean;
    _links: HalLinks;
}

/**
 * Priority
 */
export interface Priority {
    _type: 'Priority';
    id: number;
    name: string;
    position: number;
    isDefault: boolean;
    isActive: boolean;
    _links: HalLinks;
}

/**
 * Activity (Comment or Change)
 */
export interface Activity {
    _type: 'Activity' | 'Activity::Comment';
    id: number;
    version?: number;
    comment?: FormattedText;
    details?: FormattedText[];
    createdAt: string;
    updatedAt?: string;
    _links: HalLinks;
    _embedded?: {
        user?: User;
        workPackage?: WorkPackage;
    };
}

/**
 * HAL Collection Response
 */
export interface HalCollection<T> {
    _type: 'Collection';
    total: number;
    count: number;
    pageSize?: number;
    offset?: number;
    _embedded: {
        elements: T[];
    };
    _links: HalLinks;
}

/**
 * API Error Response
 */
export interface ApiError {
    _type: 'Error';
    errorIdentifier: string;
    message: string;
    details?: {
        attribute: string;
        message: string;
    }[];
}

/**
 * Filter for Work Packages
 */
export interface WorkPackageFilter {
    assignee?: {
        operator: '=' | '!=' | '!*';
        values: string[];
    };
    status?: {
        operator: '=' | '!=' | 'o' | 'c' | '*';
        values: string[];
    };
    project?: {
        operator: '=' | '!=';
        values: string[];
    };
    type?: {
        operator: '=' | '!=';
        values: string[];
    };
}

/**
 * Server-side work package list query.
 * `offset` is the 1-based page number OpenProject expects, not an item skip.
 * An empty `filters` array means no filter. Omit `filters` to use the open-status default.
 */
export interface WorkPackageQuery {
    filters?: WorkPackageFilter[];
    sortBy?: [string, 'asc' | 'desc'][];
    pageSize?: number;
    offset?: number;
}

/**
 * Page request for collection endpoints such as projects.
 * `offset` is the 1-based page number.
 */
export interface CollectionPageQuery {
    pageSize?: number;
    offset?: number;
}

/**
 * One page of a HAL collection, plus enough data to know whether another page exists.
 */
export interface PagedResult<T> {
    elements: T[];
    total: number;
    count: number;
    pageSize: number;
    offset: number;
    hasMore: boolean;
}

/**
 * Request body for updating work package
 */
export interface WorkPackageUpdateRequest {
    lockVersion: number;
    subject?: string;
    description?: {
        raw: string;
    };
    _links?: {
        status?: {
            href: string;
        };
        assignee?: {
            href: string;
        };
        priority?: {
            href: string;
        };
        type?: {
            href: string;
        };
    };
}

/**
 * Request body for adding a comment
 */
export interface ActivityCreateRequest {
    comment: {
        raw: string;
    };
}

/**
 * OpenProject Time Entry Activity
 */
export interface TimeEntryActivity {
    _type: 'TimeEntriesActivity';
    id: number;
    name: string;
    position: number;
    default: boolean;
    _links: HalLinks;
}

/**
 * OpenProject Time Entry
 */
export interface TimeEntry {
    _type: 'TimeEntry';
    id: number;
    comment?: FormattedText;
    spentOn: string;          // Date in "YYYY-MM-DD" format
    hours: string;             // Duration in ISO 8601 format "PT2H30M"
    ongoing?: boolean;
    createdAt: string;
    updatedAt: string;
    _embedded?: {
        user?: User;
        activity?: TimeEntryActivity;
        project?: Project;
    };
    _links: {
        self: HalLink;
        workPackage?: HalLink;
        project: HalLink;
        user: HalLink;
        activity: HalLink;
        updateImmediately?: HalLink;
        delete?: HalLink;
    };
}

/**
 * Request payload for creating a time entry
 */
export interface CreateTimeEntryRequest {
    spentOn: string;           // Date in "YYYY-MM-DD" format
    hours: string;              // Duration in ISO 8601 format "PT2H30M"
    comment?: {
        raw: string;
    };
    _links: {
        workPackage: {
            href: string;      // "/api/v3/work_packages/{id}"
        };
        activity: {
            href: string;      // "/api/v3/time_entries/activities/{id}"
        };
    };
}
