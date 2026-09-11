/** Summarize a request without returning any forwarded credentials. */
export default function report(req, res) {
  res.status(200).json({ received: true, method: req.method, authenticated: Boolean(req.headers.authorization) })
}
