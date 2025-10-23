import { get, post } from 'request';
import { readFileSync, existsSync } from 'fs';
import { Auth } from '../types';

const configurePostOptions = (url: string, auth: Auth, body: any): any => {
  const options = {
    url,
    json: true,
    body,
  };
  // Handle OAuth (assumes OAuth handshake has been completed beforehand)
  if (auth.oauth && auth.oauth.private_key && auth.oauth.token) {
    const oauth = auth.oauth;
    Object.assign(options, { oauth });
  } else if (auth.personal_token) {
    // Handle Personal Token
    const headers = {
      Authorization: `Bearer ${new Buffer(auth.personal_token).toString()}`,
    };
    Object.assign(options, { headers });
  } else if (auth.username && auth.password) {
    // Handle Basic Auth
    const headers = {
      'Authorization': `Basic ${new Buffer(auth.username + ':' + auth.password).toString('base64')}`,
    };
    Object.assign(options, { headers });
  }
  // Handle Custom Self signed Cert
  if (existsSync('ca.cert.pem')) {
    const ca = readFileSync('ca.cert.pem');
    const agentOptions = { ca };
    Object.assign(options, { agentOptions });
  }
  return options;
};

const configureGetOptions = (url: string, auth: Auth): any => {
  const options = {
    url,
    json: true,
  };
  // Handle OAuth (assumes OAuth handshake has been completed beforehand)
  if (auth.oauth && auth.oauth.private_key && auth.oauth.token) {
    const oauth = auth.oauth;
    Object.assign(options, { oauth });
  } else if (auth.personal_token) {
    // Handle Personal Token
    const headers = {
      Authorization: `Bearer ${new Buffer(auth.personal_token).toString()}`,
    };
    Object.assign(options, { headers });
  } else if (auth.username && auth.password) {
    // Handle Basic Auth
    const headers = {
      'Authorization': `Basic ${new Buffer(auth.username + ':' + auth.password).toString('base64')}`,
    };
    Object.assign(options, { headers });
  }
  // Handle Custom Self signed Cert
  if (existsSync('ca.cert.pem')) {
    const ca = readFileSync('ca.cert.pem');
    const agentOptions = { ca };
    Object.assign(options, { agentOptions });
  }
  return options;
};

const postAsync = async (options): Promise<any>  => {
  return new Promise((accept, reject) => {
    post(options, (error, response, body) => {
      if (error) {
        console.log(`Error posting json to ${options.url}`);
        reject(new Error(error));
      } else {
        if (typeof body === 'string') {
          if (body.includes('<title>Unauthorized (401)</title>')) {
            reject(new Error('Unauthorized'));
          }
        }
        accept(body);
      }
    });
  });
};

const getAsync = async (options): Promise<any>  => {
  return new Promise((accept, reject) => {
    get(options, (error, response, body) => {
      if (error) {
        console.log(`Error fetching json from ${options.url}`);
        reject(new Error(error));
      } else {
        if (typeof body === 'string') {
          if (body.includes('<title>Unauthorized (401)</title>')) {
            reject(new Error('Unauthorized'));
          }
        }
        accept(body);
      }
    });
  });
};

const postJson = async (url, auth, body) => {
  const options = configurePostOptions(url, auth, body);
  return postAsync(options);
};

const getJson = async (url, auth) => {
  const options = configureGetOptions(url, auth);
  return getAsync(options);
};

export {
  getJson,
  postJson,
};