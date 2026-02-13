import * as vscode from 'vscode';

/**
 * Helper functions for time tracking
 */

/**
 * Convert time input to ISO 8601 duration format (PT#H#M)
 * Supports formats: "1h 30m", "1.5h", "90m", "1h", "30m"
 */
export function parseTimeInput(input: string): string | null {
    const trimmed = input.trim().toLowerCase();
    
    // Pattern: "1h 30m" or "1h30m"
    const hoursMinutesMatch = trimmed.match(/^(\d+)\s*h\s*(\d+)\s*m$/);
    if (hoursMinutesMatch) {
        const hours = parseInt(hoursMinutesMatch[1]);
        const minutes = parseInt(hoursMinutesMatch[2]);
        return `PT${hours}H${minutes}M`;
    }
    
    // Pattern: "1.5h" or "1,5h"
    const decimalHoursMatch = trimmed.match(/^(\d+[.,]\d+)\s*h$/);
    if (decimalHoursMatch) {
        const hoursDecimal = parseFloat(decimalHoursMatch[1].replace(',', '.'));
        const totalMinutes = Math.round(hoursDecimal * 60);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        if (minutes === 0) {
            return `PT${hours}H`;
        }
        return `PT${hours}H${minutes}M`;
    }
    
    // Pattern: "2h"
    const hoursOnlyMatch = trimmed.match(/^(\d+)\s*h$/);
    if (hoursOnlyMatch) {
        const hours = parseInt(hoursOnlyMatch[1]);
        return `PT${hours}H`;
    }
    
    // Pattern: "30m"
    const minutesOnlyMatch = trimmed.match(/^(\d+)\s*m$/);
    if (minutesOnlyMatch) {
        const minutes = parseInt(minutesOnlyMatch[1]);
        return `PT${minutes}M`;
    }
    
    return null;
}

/**
 * Convert ISO 8601 duration to human-readable format
 * Example: "PT2H30M" -> "2h 30m"
 */
export function formatDuration(duration: string): string {
    const hoursMatch = duration.match(/(\d+)H/);
    const minutesMatch = duration.match(/(\d+)M/);
    
    const hours = hoursMatch ? parseInt(hoursMatch[1]) : 0;
    const minutes = minutesMatch ? parseInt(minutesMatch[1]) : 0;
    
    if (hours > 0 && minutes > 0) {
        return `${hours}h ${minutes}m`;
    } else if (hours > 0) {
        return `${hours}h`;
    } else if (minutes > 0) {
        return `${minutes}m`;
    }
    return '0m';
}

/**
 * Show a quick pick for common time presets
 */
export async function showTimeQuickPick(): Promise<string | undefined> {
    const presets = [
        { label: '15 minutes', value: 'PT15M', description: 'Quick task' },
        { label: '30 minutes', value: 'PT30M', description: 'Short work' },
        { label: '1 hour', value: 'PT1H', description: 'Standard slot' },
        { label: '2 hours', value: 'PT2H', description: 'Extended work' },
        { label: '4 hours', value: 'PT4H', description: 'Half day' },
        { label: 'Custom...', value: 'custom', description: 'Enter custom time' }
    ];
    
    const selected = await vscode.window.showQuickPick(presets, {
        placeHolder: 'Select time to log',
        title: 'Log Time - Quick Select'
    });
    
    if (!selected) {
        return undefined;
    }
    
    if (selected.value === 'custom') {
        return await showCustomTimeInput();
    }
    
    return selected.value;
}

/**
 * Show input box for custom time entry
 */
async function showCustomTimeInput(): Promise<string | undefined> {
    const input = await vscode.window.showInputBox({
        prompt: 'Enter time worked',
        placeHolder: 'Examples: 1h 30m, 1.5h, 90m',
        validateInput: (value) => {
            const parsed = parseTimeInput(value);
            if (!parsed) {
                return 'Invalid format. Use: 1h 30m, 1.5h, or 90m';
            }
            return null;
        }
    });
    
    if (!input) {
        return undefined;
    }
    
    return parseTimeInput(input) || undefined;
}

/**
 * Get today's date in YYYY-MM-DD format
 */
export function getTodayDate(): string {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
