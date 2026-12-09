export function canSignVisit(auth) {
  return ['admin', 'doctor'].includes(auth.user?.role) && auth.can('edit_visit')
}

export function canIssueVisitDocument(auth, permission, visit) {
  return canSignVisit(auth) && auth.can(permission) && ['final', 'locked'].includes(visit?.status)
}
