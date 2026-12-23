package com.mebo.robot3;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.*;
import android.speech.*;
import android.webkit.*;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.*;

@SuppressLint("MissingPermission")
public final class MainActivity extends Activity {
    private static final UUID SERVICE=UUID.fromString("0000ffe0-0000-1000-8000-00805f9b34fb");
    private static final UUID CHAR=UUID.fromString("0000ffe1-0000-1000-8000-00805f9b34fb");
    private static final UUID CCCD=UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final int PERM_BLE=10, PERM_MIC=11;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String,BluetoothDevice> devices=new LinkedHashMap<>();
    private final ArrayDeque<String> queue=new ArrayDeque<>();
    private WebView web;
    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private ScanCallback scanCallback;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic characteristic;
    private boolean ready=false, foreground=false, writing=false;
    private byte[] active;
    private int offset=0, pendingBytes=0, writeGeneration=0;
    private SpeechRecognizer recognizer;
    private AlertDialog picker;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web=new WebView(this);
        web.setBackgroundColor(0xff101214);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {return true;}
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {return true;}
        });
        web.addJavascriptInterface(new Bridge(),"MeboNative");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }
    private final class Bridge {
        @JavascriptInterface public void connect(){ui.post(()->startScan());}
        @JavascriptInterface public void disconnect(){ui.post(()->closeLink("Bağlantı kesildi"));}
        @JavascriptInterface public void send(String line){ui.post(()->enqueue(line));}
        @JavascriptInterface public void speech(){ui.post(()->startSpeech());}
    }
    private void event(String type,String json) {
        if(web!=null) web.evaluateJavascript("window.dispatchEvent(new CustomEvent("+JSONObject.quote(type)+",{detail:"+json+"}));",null);
    }
    private void link(boolean connected,String message) {
        event("mebo-link","{\"connected\":"+connected+",\"message\":"+JSONObject.quote(message)+"}");
    }
    private void data(byte[] bytes) {
        event("mebo-data",JSONObject.quote(new String(bytes,StandardCharsets.US_ASCII)));
    }
    private void speechResult(String text,String error) {
        event("mebo-speech","{\"text\":"+JSONObject.quote(text)+",\"error\":"+JSONObject.quote(error)+"}");
    }
    private boolean has(String permission){return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
    private boolean bleAllowed(){
        return Build.VERSION.SDK_INT>=31 ? has(Manifest.permission.BLUETOOTH_SCAN)&&has(Manifest.permission.BLUETOOTH_CONNECT) : has(Manifest.permission.ACCESS_FINE_LOCATION);
    }
    private void stopScan(){
        if(scanner!=null && scanCallback!=null) {
            try{scanner.stopScan(scanCallback);}catch(Exception ignored){}
        }
        scanner=null; scanCallback=null;
    }
    private void startScan(){
        if(!foreground)return;
        if(ready || gatt!=null || scanner!=null) { link(ready,"Bağlantı zaten kuruluyor veya açık");return; }
        if(!bleAllowed()){
            requestPermissions(Build.VERSION.SDK_INT>=31?
                new String[]{Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_CONNECT}:
                new String[]{Manifest.permission.ACCESS_FINE_LOCATION},PERM_BLE);
            return;
        }
        try {
            BluetoothManager manager=(BluetoothManager)getSystemService(BLUETOOTH_SERVICE);
            adapter=manager==null?null:manager.getAdapter();
            if(adapter==null || !adapter.isEnabled()){link(false,"Bluetooth’u telefon ayarlarından aç");return;}
            scanner=adapter.getBluetoothLeScanner();
            if(scanner==null){link(false,"BLE tarayıcısı kullanılamıyor");return;}
            devices.clear();
            scanCallback=new ScanCallback(){
                @Override public void onScanResult(int callbackType,ScanResult result){
                    ui.post(()->{if(scanCallback!=this)return; BluetoothDevice d=result.getDevice();devices.put(d.getAddress(),d);});
                }
                @Override public void onScanFailed(int errorCode){ui.post(()->{if(scanCallback==this){stopScan();link(false,"BLE tarama hatası: "+errorCode);}});}
            };
            ScanCallback session=scanCallback;
            scanner.startScan(null,new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),session);
            link(false,"BLE cihazları aranıyor (5 sn)...");
            ui.postDelayed(()->{if(scanCallback==session){stopScan();chooseDevice();}},5000);
        }catch(Exception e){stopScan();link(false,"Tarama başlatılamadı");}
    }
    private int robotNameRank(BluetoothDevice d){String n=d.getName();String u=n==null?"":n.toUpperCase(Locale.ROOT);return u.contains("HM")||u.contains("BT05")||u.contains("MEBO")?0:1;}
    private void chooseDevice(){
        if(!foreground)return;
        if(devices.isEmpty()){link(false,"Cihaz bulunamadı. BLE açık mı?");return;}
        BluetoothDevice[] list=devices.values().toArray(new BluetoothDevice[0]);
        Arrays.sort(list,(a,b)->Integer.compare(robotNameRank(a),robotNameRank(b)));
        String[] names=new String[list.length];
        for(int i=0;i<list.length;i++){String n=list[i].getName();names[i]=(n==null?"Adsız BLE":n)+" • "+list[i].getAddress();}
        picker=new AlertDialog.Builder(this).setTitle("Robotunu seç")
            .setItems(names,(dialog,index)->{picker=null;connectDevice(list[index]);})
            .setNegativeButton("İptal",(dialog,which)->{picker=null;link(false,"Tarama iptal edildi");})
            .setOnCancelListener(dialog->{picker=null;link(false,"Tarama iptal edildi");}).show();
    }
    private void connectDevice(BluetoothDevice device) {
        if(!foreground || !bleAllowed())return;
        try{
            gatt=device.connectGatt(this,false,callback,BluetoothDevice.TRANSPORT_LE);
            final BluetoothGatt attempt=gatt;
            link(false,"Robot bağlantısı kuruluyor...");
            ui.postDelayed(()->{if(gatt==attempt && !ready)closeLink("Bağlantı zaman aşımı");},10000);
        }catch(Exception e){closeLink("BLE bağlantısı açılamadı");}
    }
    private final BluetoothGattCallback callback=new BluetoothGattCallback(){
        @Override public void onConnectionStateChange(BluetoothGatt g,int status,int state){
            ui.post(()->{
                if(g!=gatt)return;
                if(status!=BluetoothGatt.GATT_SUCCESS || state==BluetoothProfile.STATE_DISCONNECTED){closeLink("Robot bağlantısı kesildi");return;}
                if(state==BluetoothProfile.STATE_CONNECTED){
                    try{if(!g.discoverServices())closeLink("BLE servisleri okunamadı");}
                    catch(Exception e){closeLink("BLE servis hatası");}
                }
            });
        }
        @Override public void onServicesDiscovered(BluetoothGatt g,int status){
            ui.post(()->{
                if(g!=gatt)return;
                if(status!=BluetoothGatt.GATT_SUCCESS){closeLink("BLE servis hatası");return;}
                BluetoothGattService service=g.getService(SERVICE);
                characteristic=service==null?null:service.getCharacteristic(CHAR);
                if(characteristic==null){closeLink("HM-10 / BT05 FFE0/FFE1 bulunamadı");return;}
                int props=characteristic.getProperties();
                if((props&(BluetoothGattCharacteristic.PROPERTY_WRITE|BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE))==0){closeLink("BLE yazma özelliği yok");return;}
                boolean notify=(props&BluetoothGattCharacteristic.PROPERTY_NOTIFY)!=0;
                boolean indicate=(props&BluetoothGattCharacteristic.PROPERTY_INDICATE)!=0;
                BluetoothGattDescriptor desc=characteristic.getDescriptor(CCCD);
                try{
                    if((!notify&&!indicate)||desc==null||!g.setCharacteristicNotification(characteristic,true)){closeLink("BLE telemetri bildirimi desteklenmiyor");return;}
                    byte[] value=notify?BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE:BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;
                    boolean accepted;
                    if(Build.VERSION.SDK_INT>=33)accepted=g.writeDescriptor(desc,value)==BluetoothStatusCodes.SUCCESS;
                    else{desc.setValue(value);accepted=g.writeDescriptor(desc);}
                    if(!accepted)closeLink("BLE telemetri başlatılamadı");
                }catch(Exception e){closeLink("BLE bildirim hatası");}
            });
        }
        @Override public void onDescriptorWrite(BluetoothGatt g,BluetoothGattDescriptor d,int status){
            ui.post(()->{
                if(g!=gatt)return;
                if(status!=BluetoothGatt.GATT_SUCCESS || !CCCD.equals(d.getUuid())){closeLink("Telemetri açılamadı");return;}
                ready=true;link(true,"BLE bağlandı • Mebo doğrulanıyor");
            });
        }
        @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c,byte[] value){byte[] b=value.clone();ui.post(()->{if(g==gatt && ready && CHAR.equals(c.getUuid()))data(b);});}
        @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){byte[] b=c.getValue();if(b!=null){byte[] copy=b.clone();ui.post(()->{if(g==gatt && ready && CHAR.equals(c.getUuid()))data(copy);});}}
        @Override public void onCharacteristicWrite(BluetoothGatt g,BluetoothGattCharacteristic c,int status){
            ui.post(()->{
                if(g!=gatt||!writing)return;
                if(status!=BluetoothGatt.GATT_SUCCESS){closeLink("BLE komutu iletilemedi");return;}
                writing=false;offset+=pendingBytes;
                if(active!=null&&offset>=active.length){active=null;offset=0;}
                pump();
            });
        }
    };
    private void enqueue(String raw){
        if(!ready||!foreground||raw==null)return;
        String cmd=raw.trim();
        if(cmd.length()>64||!cmd.matches("[A-Z0-9 -]+"))return;
        if(cmd.equals("STOP")){
            queue.clear();
            if(writing && active!=null){ // discard rest of incomplete command after current write
                active=Arrays.copyOf(active,offset+pendingBytes);
            } else {active=null;offset=0;}
            queue.addFirst("\nSTOP\n");
        } else{
            if(cmd.startsWith("DRIVE ") || cmd.equals("PING")){
                Iterator<String> it=queue.iterator();
                while(it.hasNext()){String item=it.next();if(cmd.startsWith("DRIVE ")?item.startsWith("DRIVE "):item.equals("PING\n"))it.remove();}
            }
            if(queue.size()>=6){closeLink("BLE komut kuyruğu tıkandı; robot durduruldu");return;}
            queue.addLast(cmd+"\n");
        }
        pump();
    }
    private void pump(){
        if(!ready||!foreground||writing||gatt==null||characteristic==null)return;
        if(active==null){
            String cmd=queue.pollFirst();if(cmd==null)return;
            active=cmd.getBytes(StandardCharsets.US_ASCII);offset=0;
        }
        byte[] chunk=Arrays.copyOfRange(active,offset,Math.min(active.length,offset+20));
        pendingBytes=chunk.length;writing=true;int seq=++writeGeneration;
        int type=(characteristic.getProperties()&BluetoothGattCharacteristic.PROPERTY_WRITE)!=0?BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT:BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
        try{
            boolean accepted;
            if(Build.VERSION.SDK_INT>=33)accepted=gatt.writeCharacteristic(characteristic,chunk,type)==BluetoothStatusCodes.SUCCESS;
            else{characteristic.setWriteType(type);characteristic.setValue(chunk);accepted=gatt.writeCharacteristic(characteristic);}
            if(!accepted){closeLink("BLE yazma başlatılamadı");return;}
            ui.postDelayed(()->{if(writing&&writeGeneration==seq)closeLink("BLE yazma zaman aşımı");},500);
        }catch(Exception e){closeLink("BLE yazma hatası");}
    }
    private void closeLink(String reason){
        stopScan();
        if(picker!=null){picker.dismiss();picker=null;}
        BluetoothGatt old=gatt;BluetoothGattCharacteristic c=characteristic;
        boolean canStop=ready&&!writing&&old!=null&&c!=null;
        gatt=null;characteristic=null;ready=false;writing=false;active=null;offset=0;queue.clear();writeGeneration++;
        if(old!=null){
            try{
                if(canStop){
                    byte[] stop="\nSTOP\n".getBytes(StandardCharsets.US_ASCII);
                    int type=(c.getProperties()&BluetoothGattCharacteristic.PROPERTY_WRITE)!=0?BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT:BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
                    if(Build.VERSION.SDK_INT>=33)old.writeCharacteristic(c,stop,type);
                    else{c.setValue(stop);c.setWriteType(type);old.writeCharacteristic(c);}
                }
            }catch(Exception ignored){}
            finally{ui.postDelayed(()->{try{old.disconnect();old.close();}catch(Exception ignored){}},canStop?100:0);}
        }
        link(false,reason);
    }
    private void startSpeech(){
        if(!foreground)return;
        if(Build.VERSION.SDK_INT<31||!SpeechRecognizer.isOnDeviceRecognitionAvailable(this)){speechResult("","Cihazda çevrimdışı ses tanıma yok. Yazılı komut kullan.");return;}
        if(!has(Manifest.permission.RECORD_AUDIO)){requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},PERM_MIC);return;}
        cancelSpeech();
        try{
            recognizer=SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            SpeechRecognizer session=recognizer;
            recognizer.setRecognitionListener(new RecognitionListener(){
                @Override public void onReadyForSpeech(Bundle b){}
                @Override public void onBeginningOfSpeech(){}
                @Override public void onRmsChanged(float f){}
                @Override public void onBufferReceived(byte[] b){}
                @Override public void onEndOfSpeech(){}
                @Override public void onError(int error){if(recognizer==session){cancelSpeech();speechResult("","Türkçe çevrimdışı tanıma kullanılamadı ("+error+"). Yazılı komutu dene.");}}
                @Override public void onResults(Bundle b){
                    if(recognizer!=session)return;
                    ArrayList<String> results=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String result=results==null||results.isEmpty()?"":results.get(0);
                    cancelSpeech();speechResult(result,result.isEmpty()?"Komut anlaşılamadı":"");
                }
                @Override public void onPartialResults(Bundle b){}
                @Override public void onEvent(int i,Bundle b){}
            });
            Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"tr-TR");
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
            recognizer.startListening(intent);
        }catch(Exception e){cancelSpeech();speechResult("","Ses tanıma başlatılamadı");}
    }
    private void cancelSpeech(){SpeechRecognizer old=recognizer;recognizer=null;if(old!=null){try{old.cancel();old.destroy();}catch(Exception ignored){}}}
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] results){
        super.onRequestPermissionsResult(code,p,results);
        if(code==PERM_BLE){if(bleAllowed())ui.postDelayed(()->startScan(),350);else link(false,"Bluetooth izni verilmedi");}
        if(code==PERM_MIC){if(has(Manifest.permission.RECORD_AUDIO))ui.postDelayed(()->startSpeech(),350);else speechResult("","Mikrofon izni verilmedi");}
    }
    @Override protected void onResume(){super.onResume();foreground=true;}
    @Override protected void onPause(){foreground=false;closeLink("Uygulama arka planda: bağlantı kapatıldı");cancelSpeech();super.onPause();}
    @Override protected void onDestroy(){closeLink("Uygulama kapatıldı");cancelSpeech();web.removeJavascriptInterface("MeboNative");web.destroy();web=null;super.onDestroy();}
}
