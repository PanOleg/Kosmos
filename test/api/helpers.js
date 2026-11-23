/** Мінімальні підробки запиту й відповіді функцій Vercel. */
export const HOST = 'horizon.example';

export function makeReq({ method = 'POST', headers = {}, body } = {}) {
  return {
    method,
    headers: {
      host: HOST,
      origin: `https://${HOST}`,
      'x-forwarded-for': '203.0.113.7',
      ...headers,
    },
    body,
  };
}

export function makeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    payload: undefined,
    ended: false,
    status(code) {
      res.statusCode = code;
      return res;
    },
    setHeader(k, v) {
      res.headers[k.toLowerCase()] = v;
      return res;
    },
    json(data) {
      res.payload = data;
      res.ended = true;
      return res;
    },
    end() {
      res.ended = true;
      return res;
    },
  };
  return res;
}
