// Entry point for the XAMPP deployment at http://localhost/Recall_Map/.
// Port 3002 is used because 3001 is the normal `npm start` dev API port.
process.env.PORT = process.env.PORT || "3002";
await import("./index.js");
