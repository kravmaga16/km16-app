const adminQuery = new URLSearchParams(location.search);
if (!adminQuery.has('embed') && (adminQuery.has('admin_order') || adminQuery.has('followup') || ['#admin', '#link-form', '#km16-followup-center'].includes(location.hash))) {
  location.replace('./adhesion-admin.html' + location.search + location.hash);
}