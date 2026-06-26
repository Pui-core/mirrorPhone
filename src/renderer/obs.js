const params = new URLSearchParams(window.location.search);
const streamUrl = params.get("streamUrl") || "";
const obsStream = document.getElementById("obsStream");

if (streamUrl.startsWith("http://127.0.0.1:")) {
  obsStream.src = streamUrl;
}
