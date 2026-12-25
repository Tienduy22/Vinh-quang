// n is the notification row. Bind role, role, user ID, in that order.
// Match the originating assignment (not any later assignment of the same request).
export const notificationVisibility = `(
 (n.audience='managers' AND ? IN ('admin','dispatcher')) OR
 (n.audience='team' AND ?='staff' AND EXISTS(
   SELECT 1 FROM rescue_team_members m JOIN rescue_assignments a ON a.team_id=m.team_id
   WHERE m.user_id=? AND m.team_id=n.team_id AND a.request_id=n.request_id AND (
     (a.status IN ('pending','accepted','active') AND (
       (n.kind='assignment_new' AND n.dedupe=a.id||':assigned') OR
       (n.kind='quote_revised' AND n.dedupe LIKE '%:revision:'||a.id)
     )) OR
     (n.kind='assignment_'||a.status AND a.status IN ('declined','cancelled','completed')
       AND n.dedupe IN (a.id||':team:'||a.status,a.id||':'||a.status))
   )
 ))
)`;
export async function notificationAllowed(db, notificationId, userId) {
    const actor = await db.prepare('SELECT role,can_staff FROM rescue_staff_roles WHERE user_id=?').bind(userId).first();
    if (!actor) return false;
    return !!await db.prepare(`SELECT 1 FROM rescue_notifications n WHERE n.id=? AND ${notificationVisibility}`).bind(notificationId,actor.role,actor.role === 'staff' || actor.can_staff ? 'staff' : '',userId).first();
}
