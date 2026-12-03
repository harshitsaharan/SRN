package com.auris.musicplayer;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONObject;

public class SrnLoginActivity extends AppCompatActivity {
    public static final String EXTRA_PROVIDER = "provider";

    private static final String SPOTIFY_LOGIN_URL =
        "https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2Fcollection%2Ftracks";
    private static final String YOUTUBE_LOGIN_URL =
        "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";

    // Chrome Mobile UA without "; wv" so Google Sign-In & Spotify work reliably inside WebView
    private static final String CLEAN_MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36";

    private WebView webView;
    private ProgressBar progressBar;
    private Button syncButton;
    private TextView statusTitle;
    private String provider = "spotify";
    private boolean finished = false;
    private boolean extractionStarted = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String p = getIntent().getStringExtra(EXTRA_PROVIDER);
        provider = "youtube".equals(p) ? "youtube" : "spotify";

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0b0b10"));
        root.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Top Navigation & Status Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#13141c"));
        int padH = dp(12);
        int padV = dp(10);
        topBar.setPadding(padH, padV + getStatusBarHeight(), padH, padV);

        Button cancelBtn = new Button(this);
        cancelBtn.setText("Close");
        cancelBtn.setAllCaps(false);
        cancelBtn.setTextColor(Color.WHITE);
        cancelBtn.setBackgroundColor(Color.TRANSPARENT);
        cancelBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        cancelBtn.setOnClickListener(v -> cancelAndClose());

        statusTitle = new TextView(this);
        statusTitle.setText("youtube".equals(provider) ? "Sign in to YouTube Music" : "Sign in to Spotify");
        statusTitle.setTextColor(Color.WHITE);
        statusTitle.setTypeface(null, Typeface.BOLD);
        statusTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        statusTitle.setSingleLine(true);
        statusTitle.setEllipsize(TextUtils.TruncateAt.END);
        statusTitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        statusTitle.setLayoutParams(titleParams);

        syncButton = new Button(this);
        syncButton.setText("Sync Library");
        syncButton.setAllCaps(false);
        syncButton.setTextColor(Color.parseColor("youtube".equals(provider) ? "#fb7185" : "#1DB954"));
        syncButton.setBackgroundColor(Color.TRANSPARENT);
        syncButton.setTypeface(null, Typeface.BOLD);
        syncButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        syncButton.setVisibility(View.GONE);
        syncButton.setOnClickListener(v -> triggerManualSync());

        topBar.addView(cancelBtn);
        topBar.addView(statusTitle);
        topBar.addView(syncButton);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        root.addView(topBar);
        root.addView(progressBar);
        root.addView(webView);
        setContentView(root);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setUserAgentString(CLEAN_MOBILE_UA);
        ws.setSupportMultipleWindows(false);
        ws.setJavaScriptCanOpenWindowsAutomatically(true);

        webView.addJavascriptInterface(new LoginBridge(), "SrnLoginBridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl() != null ? request.getUrl().toString() : "";
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    return false;
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if ("spotify".equals(provider) && url != null && url.contains("open.spotify.com")) {
                    injectSpotifyBearerHook();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (finished || url == null) return;

                if ("spotify".equals(provider) && url.startsWith("https://open.spotify.com")) {
                    injectSpotifyBearerHook();
                    syncButton.setVisibility(View.VISIBLE);
                    statusTitle.setText("Syncing Spotify Account...");
                    if (!extractionStarted) {
                        extractionStarted = true;
                        pollSpotifyExtraction(0);
                    }
                } else if ("youtube".equals(provider) && url.startsWith("https://music.youtube.com")) {
                    String sapisid = extractCookieValue("https://music.youtube.com", "SAPISID", "__Secure-3PAPISID");
                    if (!sapisid.isEmpty()) {
                        syncButton.setVisibility(View.VISIBLE);
                        statusTitle.setText("Syncing YT Music Account...");
                        if (!extractionStarted) {
                            extractionStarted = true;
                            handler.postDelayed(() -> runYtMusicExtraction(sapisid), 900);
                        }
                    }
                }
            }
        });

        webView.loadUrl("youtube".equals(provider) ? YOUTUBE_LOGIN_URL : SPOTIFY_LOGIN_URL);
    }

    private void triggerManualSync() {
        if (finished) return;
        extractionStarted = true;
        if ("spotify".equals(provider)) {
            statusTitle.setText("Syncing Spotify...");
            pollSpotifyExtraction(0);
        } else {
            String sapisid = extractCookieValue("https://music.youtube.com", "SAPISID", "__Secure-3PAPISID");
            if (!sapisid.isEmpty()) {
                statusTitle.setText("Syncing YT Music...");
                runYtMusicExtraction(sapisid);
            } else {
                statusTitle.setText("Finish Google sign-in first");
            }
        }
    }

    private void injectSpotifyBearerHook() {
        String hook = "(function(){"
            + "if(window.__srnHooked)return;window.__srnHooked=true;"
            + "var origFetch=window.fetch;"
            + "window.fetch=function(input,init){"
            + "try{var h=(init&&init.headers)||(input&&input.headers);"
            + "var auth=h&&(h.get?(h.get('authorization')||h.get('Authorization')):(h.Authorization||h.authorization));"
            + "if(auth&&auth.indexOf('Bearer ')===0){window.__srnCapturedBearer=auth.slice(7);}"
            + "}catch(e){}return origFetch.apply(this,arguments);};"
            + "var origSet=XMLHttpRequest.prototype.setRequestHeader;"
            + "XMLHttpRequest.prototype.setRequestHeader=function(k,v){"
            + "try{if(k&&k.toLowerCase()==='authorization'&&v&&v.indexOf('Bearer ')===0){window.__srnCapturedBearer=v.slice(7);}}catch(e){}"
            + "return origSet.apply(this,arguments);};"
            + "})();";
        webView.evaluateJavascript(hook, null);
    }

    private void pollSpotifyExtraction(int attempt) {
        if (finished || attempt > 16) return;
        String js = "(function(){"
            + "if(window.__srnSyncInProgress)return;"
            + "async function tryExtract(){"
            + "  var token=window.__srnCapturedBearer||'';"
            + "  try{"
            + "    var el=document.getElementById('session');"
            + "    if(el&&el.textContent){"
            + "      var sess=JSON.parse(el.textContent);"
            + "      if(sess&&sess.accessToken&&!sess.isAnonymous){token=sess.accessToken;}"
            + "    }"
            + "  }catch(e){}"
            + "  if(!token){"
            + "    try{"
            + "      var r=await fetch('/get_access_token?reason=transport&productType=web_player',{credentials:'include'});"
            + "      if(r.ok){var d=await r.json();if(d&&d.accessToken&&!d.isAnonymous)token=d.accessToken;}"
            + "    }catch(e){}"
            + "  }"
            + "  if(!token)return;"
            + "  window.__srnSyncInProgress=true;"
            + "  try{"
            + "    var meRes=await fetch('https://api.spotify.com/v1/me',{headers:{'Authorization':'Bearer '+token}});"
            + "    var me=meRes.ok?await meRes.json():{};"
            + "    SrnLoginBridge.onAuthSuccess(JSON.stringify({"
            + "      ok:true,provider:'spotify',accessToken:token,"
            + "      userId:me.id||'spotify-user',"
            + "      displayName:me.display_name||me.id||'Spotify User',"
            + "      avatarUrl:(me.images&&me.images[0]&&me.images[0].url)||''"
            + "    }));"
            + "  }catch(e){window.__srnSyncInProgress=false;}"
            + "}"
            + "tryExtract();"
            + "})();";
        webView.evaluateJavascript(js, null);
        handler.postDelayed(() -> {
            if (!finished) pollSpotifyExtraction(attempt + 1);
        }, 850);
    }

    private void runYtMusicExtraction(String sapisid) {
        String safeSapisid = JSONObject.quote(sapisid);
        String js = "(function(){"
            + "if(window.__srnYtRunning)return;window.__srnYtRunning=true;"
            + "var SAPISID=" + safeSapisid + ";"
            + "async function sha1Hex(str){"
            + "  var buf=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(str));"
            + "  return Array.from(new Uint8Array(buf)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');"
            + "}"
            + "async function ytPost(ep,body){"
            + "  var ts=Math.floor(Date.now()/1000);"
            + "  var h=await sha1Hex(ts+' '+SAPISID+' https://music.youtube.com');"
            + "  var key=(window.ytcfg&&window.ytcfg.get('INNERTUBE_API_KEY'))||'';"
            + "  var ctx=(window.ytcfg&&window.ytcfg.get('INNERTUBE_CONTEXT'))||{client:{clientName:'WEB_REMIX',clientVersion:'1.20241120.01.00'}};"
            + "  var url='/youtubei/v1/'+ep+(key?('?key='+encodeURIComponent(key)+'&prettyPrint=false'):'?prettyPrint=false');"
            + "  var r=await fetch(url,{method:'POST',credentials:'include',headers:{"
            + "    'Content-Type':'application/json',"
            + "    'Authorization':'SAPISIDHASH '+ts+'_'+h,"
            + "    'X-Origin':'https://music.youtube.com',"
            + "    'X-Goog-AuthUser':'0'"
            + "  },body:JSON.stringify(Object.assign({context:ctx},body||{}))});"
            + "  return r.ok?await r.json():null;"
            + "}"
            + "function runsText(obj){"
            + "  if(!obj)return '';if(obj.simpleText)return obj.simpleText;"
            + "  if(Array.isArray(obj.runs))return obj.runs.map(function(x){return x.text||'';}).join('');return '';"
            + "}"
            + "function walk(node,fn){"
            + "  if(!node||typeof node!=='object')return;fn(node);"
            + "  if(Array.isArray(node)){for(var i=0;i<node.length;i++)walk(node[i],fn);}"
            + "  else{var ks=Object.keys(node);for(var j=0;j<ks.length;j++)walk(node[ks[j]],fn);}"
            + "}"
            + "function parseTracksFromJson(root,albumName){"
            + "  var out=[],seen={};"
            + "  walk(root,function(n){"
            + "    var m=n.musicResponsiveListItemRenderer;if(!m)return;"
            + "    var vid=(m.playlistItemData&&m.playlistItemData.videoId)||'';"
            + "    if(!vid){walk(m,function(x){if(!vid&&x.watchEndpoint&&x.watchEndpoint.videoId)vid=x.watchEndpoint.videoId;});}"
            + "    if(!vid||seen[vid])return;seen[vid]=1;"
            + "    var cols=m.flexColumns||[];"
            + "    var title=runsText(cols[0]&&cols[0].musicResponsiveListItemFlexColumnRenderer&&cols[0].musicResponsiveListItemFlexColumnRenderer.text)||'Track';"
            + "    var sub=runsText(cols[1]&&cols[1].musicResponsiveListItemFlexColumnRenderer&&cols[1].musicResponsiveListItemFlexColumnRenderer.text)||'Artist';"
            + "    var artist=sub.split(' • ')[0].split(' &bull; ')[0].trim()||'Artist';"
            + "    var thumbs=(m.thumbnail&&m.thumbnail.musicThumbnailRenderer&&m.thumbnail.musicThumbnailRenderer.thumbnail&&m.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails)||[];"
            + "    var cover=(thumbs[thumbs.length-1]&&thumbs[thumbs.length-1].url)||('https://i.ytimg.com/vi/'+vid+'/hqdefault.jpg');"
            + "    out.push({videoId:vid,title:title,artist:artist,coverUrl:cover,album:albumName||'YouTube Music'});"
            + "  });"
            + "  return out;"
            + "}"
            + "(async function(){"
            + "  try{"
            + "    var displayName='YouTube Music Listener',handle='',avatarUrl='';"
            + "    try{"
            + "      var acc=await ytPost('account/account_menu',{});"
            + "      walk(acc,function(n){"
            + "        if(n.accountName)displayName=runsText(n.accountName)||displayName;"
            + "        if(n.channelHandle)handle=runsText(n.channelHandle)||handle;"
            + "        if(n.accountPhoto&&n.accountPhoto.thumbnails&&n.accountPhoto.thumbnails.length){"
            + "          avatarUrl=n.accountPhoto.thumbnails[n.accountPhoto.thumbnails.length-1].url||avatarUrl;"
            + "        }"
            + "      });"
            + "    }catch(e){}"
            + "    var likedJson=await ytPost('browse',{browseId:'VLLM'});"
            + "    var likedTracks=parseTracksFromJson(likedJson,'Your Likes (YT Music)');"
            + "    var plBrowse=await ytPost('browse',{browseId:'FEmusic_liked_playlists'});"
            + "    var plMeta=[],seenPl={};"
            + "    walk(plBrowse,function(n){"
            + "      var two=n.musicTwoRowItemRenderer;if(!two)return;"
            + "      var bId=two.navigationEndpoint&&two.navigationEndpoint.browseEndpoint&&two.navigationEndpoint.browseEndpoint.browseId;"
            + "      if(!bId||bId==='VLLM'||seenPl[bId])return;"
            + "      if(bId.indexOf('VL')!==0)return;"
            + "      var t=runsText(two.title)||'Playlist';"
            + "      if(t==='Your Likes'||t==='Liked Music'||t==='Episodes for Later')return;"
            + "      seenPl[bId]=1;plMeta.push({browseId:bId,title:t});"
            + "    });"
            + "    var playlists=[];"
            + "    for(var i=0;i<Math.min(12,plMeta.length);i++){"
            + "      try{"
            + "        var d=await ytPost('browse',{browseId:plMeta[i].browseId});"
            + "        var tr=parseTracksFromJson(d,plMeta[i].title);"
            + "        if(tr.length>0)playlists.push({id:'pl-yt-'+plMeta[i].browseId,name:plMeta[i].title+' (YT Music)',tracks:tr});"
            + "      }catch(e){}"
            + "    }"
            + "    var artistsBrowse=await ytPost('browse',{browseId:'FEmusic_library_corpus_artists'});"
            + "    var followedArtists=[],seenArt={};"
            + "    walk(artistsBrowse,function(n){"
            + "      var m=n.musicResponsiveListItemRenderer;if(!m)return;"
            + "      var cols=m.flexColumns||[];"
            + "      var nm=runsText(cols[0]&&cols[0].musicResponsiveListItemFlexColumnRenderer&&cols[0].musicResponsiveListItemFlexColumnRenderer.text);"
            + "      if(!nm||seenArt[nm.toLowerCase()])return;seenArt[nm.toLowerCase()]=1;"
            + "      var thumbs=(m.thumbnail&&m.thumbnail.musicThumbnailRenderer&&m.thumbnail.musicThumbnailRenderer.thumbnail&&m.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails)||[];"
            + "      var img=(thumbs[thumbs.length-1]&&thumbs[thumbs.length-1].url)||'';"
            + "      followedArtists.push({id:'yt-art-'+nm.toLowerCase().replace(/[^a-z0-9]+/g,'-'),name:nm,imageUrl:img});"
            + "    });"
            + "    SrnLoginBridge.onAuthSuccess(JSON.stringify({"
            + "      ok:true,provider:'youtube',displayName:displayName,handle:handle,avatarUrl:avatarUrl,"
            + "      likedTracks:likedTracks,playlists:playlists,followedArtists:followedArtists"
            + "    }));"
            + "  }catch(err){window.__srnYtRunning=false;}"
            + "})();"
            + "})();";
        webView.evaluateJavascript(js, null);
    }

    private String extractCookieValue(String domainUrl, String... names) {
        String raw = CookieManager.getInstance().getCookie(domainUrl);
        if (raw == null || raw.isEmpty()) return "";
        String[] parts = raw.split(";");
        for (String name : names) {
            for (String part : parts) {
                String trimmed = part.trim();
                int eq = trimmed.indexOf('=');
                if (eq > 0 && trimmed.substring(0, eq).trim().equals(name)) {
                    return trimmed.substring(eq + 1).trim();
                }
            }
        }
        return "";
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private int getStatusBarHeight() {
        int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        return resId > 0 ? getResources().getDimensionPixelSize(resId) : dp(24);
    }

    private void cancelAndClose() {
        if (finished) return;
        finished = true;
        MainActivity.dispatchNativeAuthCancelled(provider);
        finish();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            cancelAndClose();
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    public class LoginBridge {
        @JavascriptInterface
        public void onAuthSuccess(String jsonPayload) {
            runOnUiThread(() -> {
                if (finished) return;
                finished = true;
                MainActivity.dispatchNativeAuthResult(provider, jsonPayload);
                finish();
            });
        }
    }
}
