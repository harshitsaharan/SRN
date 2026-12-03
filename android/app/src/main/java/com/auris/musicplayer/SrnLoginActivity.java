package com.auris.musicplayer;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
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

public class SrnLoginActivity extends AppCompatActivity {
    public static final String EXTRA_PROVIDER = "provider";

    private static final String SPOTIFY_LOGIN_URL =
        "https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2Fcollection%2Ftracks";

    private static final String MOBILE_CHROME_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36";

    // Used once redirected to open.spotify.com so Spotify loads the real Web Player instead of "Get App" banner
    private static final String DESKTOP_CHROME_UA =
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    private WebView webView;
    private ProgressBar progressBar;
    private Button syncButton;
    private TextView statusTitle;
    private String provider = "spotify";
    private boolean finished = false;
    private boolean extractionStarted = false;
    private boolean switchedToDesktopUa = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String p = getIntent().getStringExtra(EXTRA_PROVIDER);
        provider = p != null ? p : "spotify";

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0b0b10"));
        root.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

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
        statusTitle.setText("Spotify Login (Email / OTP / Password)");
        statusTitle.setTextColor(Color.WHITE);
        statusTitle.setTypeface(null, Typeface.BOLD);
        statusTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusTitle.setSingleLine(true);
        statusTitle.setEllipsize(TextUtils.TruncateAt.END);
        statusTitle.setGravity(Gravity.CENTER);
        statusTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        syncButton = new Button(this);
        syncButton.setText("Sync Library");
        syncButton.setAllCaps(false);
        syncButton.setTextColor(Color.parseColor("#1DB954"));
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
        ws.setUserAgentString(MOBILE_CHROME_UA);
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
                // Prevent embedded WebView security block if user taps "Continue with Google"
                if (url.contains("accounts.google.com")) {
                    showGoogleBlockedHint();
                    return true;
                }
                if (url.startsWith("https://open.spotify.com") && !switchedToDesktopUa) {
                    switchToSpotifyDesktopPlayer(view, url);
                    return true;
                }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    return false;
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (url != null && url.contains("open.spotify.com")) {
                    injectSpotifyNetworkHook();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (finished || url == null) return;

                if (url.startsWith("https://open.spotify.com")) {
                    if (!switchedToDesktopUa) {
                        switchToSpotifyDesktopPlayer(view, "https://open.spotify.com/collection/tracks");
                        return;
                    }
                    injectSpotifyNetworkHook();
                    syncButton.setVisibility(View.VISIBLE);
                    statusTitle.setText("Syncing your Spotify songs...");
                    if (!extractionStarted) {
                        extractionStarted = true;
                        handler.postDelayed(() -> pollSpotifyExtraction(0), 1200);
                    }
                }
            }
        });

        webView.loadUrl(SPOTIFY_LOGIN_URL);
    }

    private void switchToSpotifyDesktopPlayer(WebView view, String targetUrl) {
        switchedToDesktopUa = true;
        WebSettings ws = view.getSettings();
        ws.setUserAgentString(DESKTOP_CHROME_UA);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        view.loadUrl(targetUrl);
    }

    private void showGoogleBlockedHint() {
        runOnUiThread(() -> {
            if (isFinishing() || finished) return;
            new AlertDialog.Builder(SrnLoginActivity.this)
                .setTitle("Use Spotify Email / Password / Code")
                .setMessage("Google Sign-In blocks in-app browsers for security. Enter your Spotify Email, Username, Password, or 6-digit Email Code right here on Spotify instead.")
                .setPositiveButton("OK", null)
                .show();
        });
    }

    private void triggerManualSync() {
        if (finished) return;
        extractionStarted = true;
        statusTitle.setText("Syncing Spotify library...");
        pollSpotifyExtraction(0);
    }

    private void injectSpotifyNetworkHook() {
        String hook = "(function(){"
            + "if(window.__srnHooked)return;window.__srnHooked=true;"
            + "var origFetch=window.fetch;"
            + "window.fetch=function(input,init){"
            + "try{"
            + "  var h=(init&&init.headers)||(input&&input.headers);"
            + "  if(h){"
            + "    var auth=h.get?(h.get('authorization')||h.get('Authorization')):(h.Authorization||h.authorization);"
            + "    if(auth&&auth.indexOf('Bearer ')===0){window.__srnBearer=auth.slice(7);}"
            + "    var ct=h.get?(h.get('client-token')||h.get('Client-Token')):(h['client-token']||h['Client-Token']);"
            + "    if(ct){window.__srnClientToken=ct;}"
            + "  }"
            + "}catch(e){}"
            + "return origFetch.apply(this,arguments);"
            + "};"
            + "var origSet=XMLHttpRequest.prototype.setRequestHeader;"
            + "XMLHttpRequest.prototype.setRequestHeader=function(k,v){"
            + "try{"
            + "  if(k&&k.toLowerCase()==='authorization'&&v&&v.indexOf('Bearer ')===0){window.__srnBearer=v.slice(7);}"
            + "  if(k&&k.toLowerCase()==='client-token'&&v){window.__srnClientToken=v;}"
            + "}catch(e){}"
            + "return origSet.apply(this,arguments);"
            + "};"
            + "})();";
        webView.evaluateJavascript(hook, null);
    }

    private void pollSpotifyExtraction(int attempt) {
        if (finished || attempt > 24) return;
        String js = "(function(){"
            + "if(window.__srnSyncInProgress)return;"
            + "async function runSync(){"
            + "  var token=window.__srnBearer||'';"
            + "  var clientToken=window.__srnClientToken||'';"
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
            + "  var domRows=document.querySelectorAll('[data-testid=\"tracklist-row\"]');"
            + "  var sidebarLinks=document.querySelectorAll('a[href*=\"/playlist/\"]');"
            + "  if(!token && domRows.length===0 && sidebarLinks.length===0)return;"
            + "  window.__srnSyncInProgress=true;"
            + "  var hdrs={'Authorization':'Bearer '+token};"
            + "  if(clientToken)hdrs['client-token']=clientToken;"
            + "  var me={};"
            + "  if(token){"
            + "    try{var mr=await fetch('https://api.spotify.com/v1/me',{headers:hdrs});if(mr.ok)me=await mr.json();}catch(e){}"
            + "  }"
            + "  var likedTracks=[];var playlists=[];var followedArtists=[];"
            + "  function mapApiTrack(item){"
            + "    if(!item||!item.name)return null;"
            + "    var arts=Array.isArray(item.artists)?item.artists.map(function(a){return a.name;}).filter(Boolean):[];"
            + "    var imgs=(item.album&&item.album.images)||[];"
            + "    return {"
            + "      id:'sp-'+(item.id||(item.name+'-'+Date.now())),"
            + "      title:item.name,"
            + "      artist:arts.join(', ')||'Artist',"
            + "      album:(item.album&&item.album.name)||'Spotify',"
            + "      duration:Math.max(30,Math.round((item.duration_ms||210000)/1000)),"
            + "      coverUrl:(imgs[0]&&imgs[0].url)||''"
            + "    };"
            + "  }"
            + "  if(token){"
            + "    try{"
            + "      var tr=await fetch('https://api.spotify.com/v1/me/tracks?limit=50',{headers:hdrs});"
            + "      if(tr.ok){"
            + "        var tj=await tr.json();"
            + "        (tj.items||[]).forEach(function(e){var m=mapApiTrack(e.track);if(m)likedTracks.push(m);});"
            + "      }"
            + "    }catch(e){}"
            + "    try{"
            + "      var pr=await fetch('https://api.spotify.com/v1/me/playlists?limit=25',{headers:hdrs});"
            + "      if(pr.ok){"
            + "        var pj=await pr.json();"
            + "        var list=(pj.items||[]).filter(function(p){return p&&p.id&&p.name;}).slice(0,15);"
            + "        for(var i=0;i<list.length;i++){"
            + "          try{"
            + "            var prt=await fetch('https://api.spotify.com/v1/playlists/'+encodeURIComponent(list[i].id)+'/tracks?limit=80',{headers:hdrs});"
            + "            if(prt.ok){"
            + "              var ptj=await prt.json();"
            + "              var pts=(ptj.items||[]).map(function(x){return mapApiTrack(x.track);}).filter(Boolean);"
            + "              if(pts.length>0)playlists.push({id:'pl-sp-'+list[i].id,name:list[i].name+' (Spotify)',tracks:pts});"
            + "            }"
            + "          }catch(e){}"
            + "        }"
            + "      }"
            + "    }catch(e){}"
            + "    try{"
            + "      var fr=await fetch('https://api.spotify.com/v1/me/following?type=artist&limit=50',{headers:hdrs});"
            + "      if(fr.ok){"
            + "        var fj=await fr.json();"
            + "        ((fj.artists&&fj.artists.items)||[]).forEach(function(a){"
            + "          if(a&&a.name)followedArtists.push({id:'sp-art-'+a.id,name:a.name,imageUrl:(a.images&&a.images[0]&&a.images[0].url)||''});"
            + "        });"
            + "      }"
            + "    }catch(e){}"
            + "  }"
            + "  if(likedTracks.length===0 && domRows.length>0){"
            + "    domRows.forEach(function(row,idx){"
            + "      try{"
            + "        var titleEl=row.querySelector('a[href*=\"/track/\"] div')||row.querySelector('a[href*=\"/track/\"]');"
            + "        var artEls=row.querySelectorAll('a[href*=\"/artist/\"]');"
            + "        var title=titleEl?titleEl.textContent.trim():'';"
            + "        if(!title)return;"
            + "        var artist=Array.prototype.map.call(artEls,function(a){return a.textContent.trim();}).filter(Boolean).join(', ')||'Artist';"
            + "        var imgEl=row.querySelector('img');"
            + "        var hrefEl=row.querySelector('a[href*=\"/track/\"]');"
            + "        var tid=(hrefEl&&hrefEl.getAttribute('href').split('/track/')[1])||('dom-'+idx);"
            + "        likedTracks.push({id:'sp-'+tid,title:title,artist:artist,album:'Liked Songs (Spotify)',duration:210,coverUrl:(imgEl&&imgEl.src)||''});"
            + "      }catch(e){}"
            + "    });"
            + "  }"
            + "  if(playlists.length===0 && sidebarLinks.length>0){"
            + "    var seenPl={};var plIds=[];"
            + "    sidebarLinks.forEach(function(a){"
            + "      var m=(a.getAttribute('href')||'').match(/\\/playlist\\/([a-zA-Z0-9]+)/);"
            + "      if(m&&!seenPl[m[1]]){seenPl[m[1]]=1;plIds.push({id:m[1],name:a.textContent.trim()||'Spotify Playlist'});}"
            + "    });"
            + "    for(var k=0;k<Math.min(10,plIds.length);k++){"
            + "      try{"
            + "        var er=await fetch('https://open.spotify.com/embed/playlist/'+plIds[k].id);"
            + "        if(er.ok){"
            + "          var html=await er.text();"
            + "          var nm=html.match(/<script id=\"__NEXT_DATA__\" type=\"application\\/json\">(.*?)<\\/script>/);"
            + "          if(nm){"
            + "            var nj=JSON.parse(nm[1]);"
            + "            var ent=nj&&nj.props&&nj.props.pageProps&&nj.props.pageProps.state&&nj.props.pageProps.state.data&&nj.props.pageProps.state.data.entity;"
            + "            var cov=(ent&&ent.coverArt&&ent.coverArt.sources&&ent.coverArt.sources[0]&&ent.coverArt.sources[0].url)||'';"
            + "            var trList=(ent&&ent.trackList)||[];"
            + "            var mapped=trList.filter(function(x){return x&&x.title;}).map(function(x,j){"
            + "              return {id:'sp-em-'+plIds[k].id+'-'+j,title:x.title,artist:(x.subtitle||'Artist').replace(/\\s+•\\s+/g,', '),album:ent.name||plIds[k].name,duration:Math.max(30,Math.round((x.duration||210000)/1000)),coverUrl:cov};"
            + "            });"
            + "            if(mapped.length>0)playlists.push({id:'pl-sp-'+plIds[k].id,name:(ent.name||plIds[k].name)+' (Spotify)',tracks:mapped});"
            + "          }"
            + "        }"
            + "      }catch(e){}"
            + "    }"
            + "  }"
            + "  if(likedTracks.length===0 && playlists.length===0 && !me.id && attemptCount<10){"
            + "    window.__srnSyncInProgress=false;return;"
            + "  }"
            + "  SrnLoginBridge.onAuthSuccess(JSON.stringify({"
            + "    ok:true,provider:'spotify',accessToken:token||'webview-sync',"
            + "    userId:me.id||'spotify-user',"
            + "    displayName:me.display_name||me.id||'Spotify User',"
            + "    avatarUrl:(me.images&&me.images[0]&&me.images[0].url)||'',"
            + "    likedTracks:likedTracks,playlists:playlists,followedArtists:followedArtists"
            + "  }));"
            + "}"
            + "var attemptCount=" + attempt + ";"
            + "runSync();"
            + "})();";
        webView.evaluateJavascript(js, null);
        handler.postDelayed(() -> {
            if (!finished) pollSpotifyExtraction(attempt + 1);
        }, 1000);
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
