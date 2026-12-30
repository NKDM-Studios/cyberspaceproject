// Direction based paintings for the room cube; the simulation only samples the finished cube.
// Every motif is continuous across the six faces, so no random value depends on screen position.
export const paint = `
  varying vec2 tile;
  uniform int face;
  uniform sampler2D ink;
  vec3 direction(vec2 p) {
    if(face==0)return vec3(1.,-p.y,-p.x);
    if(face==1)return vec3(-1.,-p.y,p.x);
    if(face==2)return vec3(p.x,1.,p.y);
    if(face==3)return vec3(p.x,-1.,-p.y);
    if(face==4)return vec3(p.x,-p.y,1.);
    return vec3(-p.x,-p.y,-1.);
  }
  float soft(float x) { return 1./(1.+x*x); }
  float noiseAt(vec2 p) {
    vec2 q=fract(p);
    return textureLod(ink,(floor(p)+q*q*(3.-2.*q)+.5)/256.,0.).r;
  }
  float field(vec2 p) {
    float n=0.,b=.53;
    for(int i=0;i<6;i++) {
      n+=b*noiseAt(p);
      p=mat2(1.63,1.26,-1.26,1.63)*p+13.;
      b*=.49;
    }
    return n;
  }
  float stars(vec3 d) {
    vec3 p=d*178.;
    vec3 c=floor(p);
    vec2 q=(c.xy+c.z*vec2(37.,113.)+.5)/256.;
    vec3 a=textureLod(ink,q,0.).rgb;
    float r=length(fract(p)-vec3(.3+.4*a.gb,.5));
    return step(.975,a.r)*(1.-smoothstep(.02,.26,r))*(.18+1.9*pow(a.r,150.));
  }
  vec3 sky(vec3 d) {
    vec3 sun=normalize(vec3(.343,.215,-1.));
    float flare=length(d-sun);
    vec2 p=vec2(d.x-.32*d.z,d.y-.21*d.x);
    float nebula=field(p*4.+field(p*3.)*1.6);
    float streak=abs(p.y+.025+.20*(field(p*2.7)-.5));
    float cloud=pow(nebula,3.)*soft(streak*6.);
    vec3 blue=vec3(.125,.52,.85);
    vec3 c=vec3(.004,.012,.034)+blue*cloud*1.45+vec3(.07,.12,.19)*field(p*13.)*soft(streak*16.);
    c+=stars(d)+.35*stars(d.yzx*.48);
    c+=vec3(.30,.66,1.)*(soft(flare*6.)+1.8*soft(flare*27.));
    vec3 axis=normalize(vec3(.27,.96,-.08));
    vec3 center=normalize(vec3(.156,.128,-1.));
    vec3 v=d-center*dot(center,d);
    float rad=.202,dist=length(v);
    if(dot(center,d)>0.) {
      vec3 n=(v-center*sqrt(max(0.,rad*rad-dist*dist)))/rad;
      vec3 light=normalize(vec3(.73,.61,-.50));
      float l=smoothstep(-.13,.53,dot(n,light));
      float rim=soft((rad-dist)*129.);
      vec2 uv=vec2(n.x-n.z*.63,n.y+n.z*.21);
      float rock=field(11.*uv+2.*field(5.*uv));
      vec3 land=vec3(.003,.009,.023)+l*vec3(.2,.52,.88)*(.11+rock*rock);
      land+=l*vec3(.65,.82,1.)*smoothstep(.53,.82,rock);
      land+=vec3(.013,.035,.056)*soft((dist-rad)*17.);
      c=mix(land,c,smoothstep(rad-.001,rad+.001,dist));
      c+=blue*rim*(.06+1.3*l)+blue*l*.3*soft((dist-rad)*32.);
      float k=dot(d,axis);
      vec3 ring=(d*dot(center,axis)/max(k,.002)-center);
      float radius=length(ring);
      float aa=clamp(fwidth(radius)*.78,.002,.023);
      float cover=smoothstep(.259-aa,.273+aa,radius)*(1.-smoothstep(.41,.54,radius));
      float sweep=1.-smoothstep(.001,.009+aa,abs(radius-.388));
      float gap=1.-smoothstep(.002,.011+aa,abs(radius-.324));
      float bands=.51+.22*cos(radius*105.)+.08*cos(radius*172.);
      float ringLight=mix(bands,.48,smoothstep(.005,.021,aa));
      float visible=dot(ring,center)<0.?1.:smoothstep(rad-.002,rad+.002,dist);
      float lit=cover*(ringLight+.24*sweep)*(1.-.91*gap)*step(.002,k)*visible;
      c+=vec3(.31,.52,.67)*lit;
    }
    c+=vec3(.64,.82,1.)*(5.*soft(flare*180.)+.27*soft((d.y-sun.y)*800.)*soft(flare*4.));
    return c;
  }
  float ridge(vec2 p,float h) {
    return field(vec2(p.x*3.,p.y*3.+h))*.33+field(p*17.+h)*.03;
  }
  vec3 polar(vec3 d) {
    vec2 p=d.xz;
    float h=d.y+.075;
    bool sea=h<0.;
    vec2 lake=vec2(d.x*13.,h*81.);
    float swell=noiseAt(lake+noiseAt(lake*.48));
    float wave=.7*swell+.3*noiseAt(lake*1.74+.74*swell);
    float reflection=smoothstep(.002,.20,-h);
    float y=abs(h)+(wave-.5)*.032*reflection;
    float light=dot(normalize(p+1e-6),normalize(vec2(-.33,-1.)));
    float dawn=soft((1.-light)*15.);
    vec3 mist=vec3(.13,.34,.49)+vec3(.46,.51,.5)*dawn;
    vec3 c=mix(vec3(.002,.011,.036),mist,exp(-y*7.));
    float a=p.x+.27*p.y;
    float bend=.19+.13*sin(3.1*a+2.42)+.042*sin(11.*a+1.)+.053*field(p*13.);
    float f=y-bend;
    vec2 stripe=vec2((a+y*.35)*59.,p.y*3.);
    vec3 aurora=mix(vec3(.023,.53,.44),vec3(.12,.19,.53),smoothstep(.02,.37,f));
    c+=aurora*exp(-abs(f)*(f>0.?6.:42.))*(.31+.8*noiseAt(stripe)+.27*noiseAt(stripe*4.));
    c+=vec3(.056,.17,.22)*soft((y-bend*.52)*49.)*(.25+field(p*16.));
    c+=stars(d)*smoothstep(.08,.38,y)*.78;
    float moon=length(vec2((p.x-.31*p.y),y-.18));
    if(d.z<0.)c+=vec3(.85,.96,1.)*(1.46*(1.-smoothstep(.026,.03,moon))+.47*soft(moon*19.));
    for(int i=0;i<4;i++) {
      float z=float(i);
      float r=max(.008,ridge(p,7.3*z)-.047*z-.036+.12*abs(p.x)-.09*dawn);
      vec3 snow=vec3(.17,.28,.39)*smoothstep(.07,.14,r)*smoothstep(.45,.66,field(p*44.+vec2(y*24.,y*6.)));
      vec3 hills=vec3(.004,.021,.047)+(snow+.34*mist)*exp(-z*.86);
      c=mix(c,hills,(1.-smoothstep(r-.001,r+.001,y)));
    }
    if(sea) {
      float trail=soft((p.x-.31*p.y+.055*(wave-.5))*15.);
      vec3 surface=c*(.32+.17*wave)*exp(2.4*h)+vec3(.004,.023,.046);
      surface+=vec3(.25,.39,.45)*trail*(.15+.68*pow(wave,3.))*soft((h+.2)*4.);
      surface+=vec3(.014,.036,.05)*wave*swell;
      c=mix(c,surface,smoothstep(0.,.028,-h));
    }
    return c;
  }
  vec3 hall(vec3 d) {
    float h=d.y+.176*length(d.xz);
    float wave=noiseAt(vec2(d.x*15.,d.y*126.));
    float y=abs(h)+(h<0.?(wave-.5)*.021:0.);
    vec2 p=d.xz;
    vec3 fog=vec3(.058,.136,.207);
    float beam=soft((d.x-.18*y)*6.);
    vec3 c=mix(vec3(.009,.029,.048),fog,soft((y-.24)*2.8));
    c+=vec3(.12,.28,.36)*beam*soft((y-.42)*2.);
    float textureA=field(p*vec2(21.,14.)+vec2(y*4.,y*8.));
    float rough=field(vec2(d.x,d.z)*22.+y*4.);
    float arc=length(vec2(d.x,d.z))+.045*textureA;
    float edge=.86+.16*abs(p.x)+.17*textureA;
    float ceiling=1.-smoothstep(edge-.025,edge+.035,arc);
    c=mix(c,vec3(.003,.013,.028)*(.5+textureA),ceiling*.88);
    for(int i=0;i<5;i++) {
      float z=float(i);
      float span=.20*pow(1.52,z);
      float wall=abs(d.x)/(abs(d.z)+.0001);
      float arch=length(vec2(wall,max(0.,y-span*.56)/(abs(d.z)+.2)));
      float cut=max(wall,arch*.88);
      float lip=(cut-span)/span;
      float erode=.27*(textureA-.5)+.098*(rough-.5);
      float taper=smoothstep(.15,.43,y);
      erode+=.17*taper*(field(vec2(p.x*49.,y*3.))-.5);
      float aa=clamp(fwidth(lip+erode)*.96,.014,.078);
      float stone=smoothstep(-aa,aa,lip+erode)*(1.-smoothstep(.28-aa,.28+aa,lip-erode));
      float trim=soft((lip+.022+erode*.09)*164.)*step(y,span*.57);
      float seam=abs(fract(y*22./span)-.5);
      float stria=sin(wall*187./span+rough*3.)*.5+.5;
      float band=step(seam,.028)*.5+stria*.2+rough;
      vec3 faceColor=vec3(.003,.012,.022)+fog*exp(-.79*z)*.68;
      faceColor+=vec3(.03,.075,.105)*band*soft((lip+.02)*12.);
      float shaft=soft((wall-span*.88-y*.11)*28.);
      c+=vec3(.075,.21,.23)*shaft*textureA;
      c=mix(c,faceColor,stone);
      c+=vec3(.21,.69,.76)*(.53*trim+step(.92,noiseAt(floor(vec2(y*245.,wall*160.))))*stone*pow(stria,6.)*.63);
      float bridge=soft((y-.034*(z+1.))*850.);
      c+=vec3(.09,.24,.31)*bridge*(1.-smoothstep(span*.5,span,wall))*.16;
    }
    float ash=field(p*10.+2.*y);
    float b=abs(p.x-.24*y+.085);
    float shaft=soft(b*15.)*(.05+noiseAt(vec2(31.*b,4.))*.54+.24*noiseAt(vec2(175.*b,1.)));
    c+=vec3(.45,.79,.83)*shaft*(.42+.93*y)*(.54+textureA);
    c+=vec3(.14,.28,.31)*soft(y*21.)*ash;
    float vault=field(vec2(p.x*11.+2.*p.y,p.y*5.+y*4.))*.29;
    float roof=.58+vault-.28*abs(p.x)-.06*rough-.1*field(vec2(p.x*104.,y*2.));
    c=mix(c,vec3(.007,.017,.024)*(.15+rough),smoothstep(roof,roof+.04,y));
    c*=.14+.62*soft((y-.14)*6.)+.4*soft((abs(p.x)-.5)*7.);
    c+=vec3(.14,.28,.33)*soft((p.x-.24*y+.085)*55.)*(1.-smoothstep(.12,.45,y));
    c+=stars(d*.85)*.32;
    vec3 water=c*(.24+.17*wave)*exp(min(0.,h)*3.)+vec3(.003,.011,.02);
    c=mix(c,water,smoothstep(.0,.017,-h));
    c+=vec3(.024,.068,.084)*soft(h*54.)*(.35+ash);
    return c;
  }
  void main() {
    vec3 d=normalize(direction(tile));
    vec3 col=vec3(0.);
    if(KIND==1)col=sky(d);
    else {
      vec2 shift=fwidth(tile)*.25;
      for(int i=0;i<4;i++) {
        vec2 p=tile+shift*vec2(i<2?-1.:1.,i==0||i==2?-1.:1.);
        vec3 v=normalize(direction(p));
        col+=.25*(KIND==2?hall(v):polar(v));
      }
    }
    gl_FragColor=vec4(sqrt(clamp(col*.5,0.,1.)),1.);
  }
`
