import { appPromise } from "../server.ts";
import serverless from "serverless-http";

let handler: any;

export default async function (req: any, res: any) {
  if (!handler) {
    const app = await appPromise;
    handler = serverless(app);
  }
  return handler(req, res);
}
