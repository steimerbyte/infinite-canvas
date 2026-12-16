export function greeting() {
    const hour = new Date().getHours();
    if (hour < 6) return "It's late";
    if (hour < 12) return "Good morning";
    if (hour < 14) return "Good afternoon";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
}
