// Errors the backends throw; the UI turns them into messages.
export class ConflictError extends Error { constructor(doc) { super("Conflict"); this.name = "ConflictError"; this.doc = doc; } }
export class AuthError extends Error { constructor(msg, reason = "") { super(msg); this.name = "AuthError"; this.reason = reason; } }
export class NetworkError extends Error { constructor(msg) { super(msg); this.name = "NetworkError"; } }
export class ServerError extends Error { constructor(msg, status, code = "") { super(msg); this.name = "ServerError"; this.status = status; this.code = code; } }
