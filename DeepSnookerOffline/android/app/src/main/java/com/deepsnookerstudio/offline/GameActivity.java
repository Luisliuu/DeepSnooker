package com.deepsnookerstudio.offline;

import android.app.*;
import android.content.Intent;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.zip.*;

public final class GameActivity extends Activity {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private WebView page;
    private FrameLayout frame;
    private TextView status;
    private String origin;
    private View full;
    private WebChromeClient.CustomViewCallback fullCallback;
    private ValueCallback<Uri[]> picker;
    private String saveId;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        immersive();
        frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(8,22,18));
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setTextColor(Color.rgb(238,205,150));
        status.setTextSize(19);
        status.setText("DeepSnooker\n正在准备离线球桌…");
        frame.addView(status);
        setContentView(frame);
        if (Build.VERSION.SDK_INT>=28) {
            frame.setOnApplyWindowInsetsListener((v, insets)->{
                DisplayCutout c=insets.getDisplayCutout();
                if (c!=null) v.setPadding(c.getSafeInsetLeft(),c.getSafeInsetTop(),
                                          c.getSafeInsetRight(),c.getSafeInsetBottom());
                return insets;
            });
        }
        worker.execute(()->{
            try {
                File folder = prepare();
                if (!Python.isStarted()) Python.start(new AndroidPlatform(getApplicationContext()));
                Python py = Python.getInstance();
                py.getModule("sys").get("path").callAttr("insert",0,folder.getAbsolutePath());
                String[] values = py.getModule("offline").callAttr("start").toString().split(" ");
                runOnUiThread(()->{
                    if (isFinishing() || isDestroyed()) return;
                    try { open(values[0],values[1]); }
                    catch (Exception e) { fail(e); }
                });
            } catch (Exception|LinkageError e) { runOnUiThread(()->fail(e)); }
        });
    }

    private File prepare() throws IOException {
        byte[] key = new byte[64];
        try (DataInputStream input = new DataInputStream(getAssets().open("game.sha256"))) {
            input.readFully(key);
        }
        String id = new String(key, StandardCharsets.US_ASCII);
        if (!id.matches("[a-f0-9]{64}")) throw new IOException("Invalid package");
        File dir = new File(getFilesDir(),"game-"+id);
        File ready = new File(dir, ".complete");
        if (ready.isFile()) return dir;
        try (ZipInputStream zip=new ZipInputStream(getAssets().open("game.zip"))) {
            ZipEntry entry;
            byte[] buffer=new byte[65536];
            while ((entry=zip.getNextEntry())!=null) {
                if (entry.isDirectory()) continue;
                File dest=new File(dir,entry.getName());
                if (!dest.getCanonicalPath().startsWith(dir.getCanonicalPath()+"/")) throw new IOException();
                dest.getParentFile().mkdirs();
                try (OutputStream out = new BufferedOutputStream(new FileOutputStream(dest))) {
                    int count;
                    while ((count=zip.read(buffer))!=-1) out.write(buffer,0,count);
                }
            }
        }
        if (!new File(dir,"offline.py").isFile() || !ready.createNewFile()) throw new IOException("Incomplete game");
        return dir;
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }
    private void fail(Throwable e) {
        android.util.Log.e("DSOffline","Offline startup",e);
        status.setVisibility(View.VISIBLE);
        status.bringToFront();
        status.setText("球桌启动失败，请重新打开应用并检查系统 WebView。\n"+e.getClass().getSimpleName());
    }

    private void open(String host,String token) {
        origin=host;
        page=new WebView(this);
        page.setBackgroundColor(Color.rgb(8,22,18));
        frame.addView(page,0);
        WebSettings s=page.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
                return !request.getUrl().toString().startsWith(origin+"/");
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req) {
                String u=req.getUrl().toString();
                if (u.startsWith(origin+"/") || u.startsWith("blob:"+origin+"/") || u.startsWith("data:"))
                    return null;
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView web,String url) {
                if(url.startsWith(origin+"/")) status.setVisibility(View.GONE);
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest req,WebResourceError e) {
                if(req.isForMainFrame()) fail(new IOException(e.getDescription().toString()));
            }
        });
        page.setWebChromeClient(new WebChromeClient(){
            @Override public void onShowCustomView(View v,CustomViewCallback cb){
                if(full!=null){cb.onCustomViewHidden();return;}
                full=v;fullCallback=cb; frame.addView(v);immersive();
            }
            @Override public void onHideCustomView(){ hideFull(); }
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> result,FileChooserParams p) {
                if(picker!=null) picker.onReceiveValue(null);
                picker=result;
                Intent select=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String[] types=p.getAcceptTypes();
                select.setType(types.length>0 && types[0].startsWith("audio")?"audio/*":"*/*");
                try { startActivityForResult(select,70); }
                catch(Exception e){picker.onReceiveValue(null);picker=null;}
                return true;
            }
        });
        page.addJavascriptInterface(new Export(),"DSExport");
        CookieManager cm=CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(page,false);
        cm.setCookie(origin+"/","DSOffline="+token+"; Path=/; HttpOnly; SameSite=Strict",ok->{
            if(page!=null && ok) page.loadUrl(origin+"/");
            else if(page!=null) fail(new IOException("Cookie unavailable"));
        });
    }
    private void hideFull() {
        if(full!=null){frame.removeView(full);full=null;fullCallback.onCustomViewHidden();immersive();}
    }

    // Exports are streamed in bounded chunks, exclusively to a user-selected document.
    private final class Export {
        @JavascriptInterface public void choose(String id,String ext) {
            if (!id.matches("[0-9]{1,20}") || !("mp4".equals(ext)||"png".equals(ext))) return;
            runOnUiThread(()->{
                if (saveId!=null || page==null) return;
                String current=page.getUrl();
                if (!(origin+"/studio").equals(current) && !(origin+"/en/studio").equals(current)) return;
                saveId=id;
                Intent dest=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("png".equals(ext)?"image/png":"video/mp4")
                    .putExtra(Intent.EXTRA_TITLE,"DeepSnooker-"+id+"."+ext);
                try {startActivityForResult(dest,71);}
                catch(Exception e){cancelExport("没有可用的文件管理器");}
            });
        }
    }
    private void cancelExport(String msg){
        saveId=null;
        if(page!=null) page.evaluateJavascript("delete window.dsExportRead",null);
        Toast.makeText(this,msg,Toast.LENGTH_SHORT).show();
    }
    private void pump(OutputStream stream,int offset){
        if(page==null || saveId==null || offset>268435456){
            try{stream.close();}catch(IOException ignored){}
            cancelExport("导出已中止");return;
        }
        page.evaluateJavascript("window.dsExportRead && window.dsExportRead('"+saveId+"',"+offset+")", encoded->{
            worker.execute(()->{
                try{
                    if (encoded==null || !encoded.startsWith("\"")) throw new IOException();
                    String b=encoded.substring(1,encoded.length()-1);
                    if(b.isEmpty()){
                        stream.close();runOnUiThread(()->cancelExport("已保存"));return;
                    }
                    byte[] data=android.util.Base64.decode(b,android.util.Base64.DEFAULT);
                    stream.write(data);
                    runOnUiThread(()->pump(stream,offset+data.length));
                }catch(Exception e){
                    try{stream.close();}catch(IOException ignored){}
                    runOnUiThread(()->cancelExport("保存失败"));
                }
            });
        });
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if(code==70 && picker!=null){
            Uri u=result==RESULT_OK && data!=null?data.getData():null;
            picker.onReceiveValue(u!=null && "content".equals(u.getScheme())?new Uri[]{u}:null);
            picker=null;
        }
        if(code==71 && saveId!=null){
            Uri u=result==RESULT_OK && data!=null?data.getData():null;
            if(u==null || !"content".equals(u.getScheme())){cancelExport("已取消保存");return;}
            worker.execute(()->{
                try{
                    OutputStream stream=getContentResolver().openOutputStream(u,"w");
                    if(stream==null)throw new IOException();
                    runOnUiThread(()->pump(stream,0));
                }catch(Exception e){runOnUiThread(()->cancelExport("保存失败"));}
            });
        }
    }
    @Override public void onBackPressed(){
        if(full!=null)hideFull();
        else if(page!=null && !((origin+"/").equals(page.getUrl()))) page.loadUrl(origin+"/");
        else new AlertDialog.Builder(this).setTitle("退出 DeepSnooker？")
            .setMessage("退出后当前球局将结束。").setNegativeButton("继续",null)
            .setPositiveButton("退出",(d,n)->finishAndRemoveTask()).show();
    }
    @Override protected void onPause(){if(page!=null) page.onPause(); super.onPause();}
    @Override protected void onResume(){super.onResume();if(page!=null)page.onResume();immersive();}
    @Override protected void onDestroy(){
        if(picker!=null)picker.onReceiveValue(null);
        if(page!=null){frame.removeView(page);page.destroy();page=null;}
        super.onDestroy();
        if(isFinishing())android.os.Process.killProcess(android.os.Process.myPid());
    }
}
